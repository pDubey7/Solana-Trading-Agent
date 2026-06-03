import { PublicKey, VersionedTransactionResponse } from '@solana/web3.js';
import { eq, inArray } from 'drizzle-orm';
import { db } from '../db';
import { walletWatchlist, walletEvents } from '../db/schema';
import { redis } from './redis';
import { getConnection } from './solana';

const REDIS_HEARTBEAT_KEY = 'poller:heartbeat';
const REDIS_EVENT_CHANNEL = 'wallet:events';
const SIGNATURES_PER_WALLET = 10;

// ─── transaction parsing ──────────────────────────────────────────────────────

function getAccountKeys(tx: VersionedTransactionResponse): string[] {
  const msg = tx.transaction.message;
  // Both legacy Message and MessageV0 expose staticAccountKeys in web3.js 1.x
  // versioned response format.
  if ('staticAccountKeys' in msg) {
    return msg.staticAccountKeys.map((k) => k.toBase58());
  }
  // Fallback for legacy message shape
  if ('accountKeys' in msg) {
    return (msg as unknown as { accountKeys: PublicKey[] }).accountKeys.map((k) =>
      k.toBase58(),
    );
  }
  return [];
}

interface ParsedEvent {
  walletAddress: string;
  signature: string;
  tokenMint: string | null;
  action: 'buy' | 'sell';
  amountSol: string;
  amountToken: string | null;
  timestamp: Date;
  rawJson: unknown;
}

function parseTransaction(
  tx: VersionedTransactionResponse,
  walletAddress: string,
  signature: string,
): ParsedEvent[] {
  if (!tx.meta) return [];

  const accountKeys = getAccountKeys(tx);
  const walletIndex = accountKeys.indexOf(walletAddress);
  if (walletIndex === -1) return [];

  const preSol = tx.meta.preBalances[walletIndex] ?? 0;
  const postSol = tx.meta.postBalances[walletIndex] ?? 0;
  // Net SOL change in SOL (subtract fees to get true delta)
  const solDelta = (postSol - preSol) / 1e9;

  const preTokens = tx.meta.preTokenBalances ?? [];
  const postTokens = tx.meta.postTokenBalances ?? [];

  const events: ParsedEvent[] = [];

  // Detect SPL-token transfers for this wallet
  for (const post of postTokens) {
    if (post.owner !== walletAddress) continue;

    const pre = preTokens.find(
      (p) => p.mint === post.mint && p.owner === walletAddress,
    );
    const preAmt = parseFloat(pre?.uiTokenAmount?.uiAmountString ?? '0');
    const postAmt = parseFloat(post.uiTokenAmount?.uiAmountString ?? '0');
    const tokenDelta = postAmt - preAmt;
    if (tokenDelta === 0) continue;

    events.push({
      walletAddress,
      signature,
      tokenMint: post.mint,
      action: tokenDelta > 0 ? 'buy' : 'sell',
      amountSol: Math.abs(solDelta).toFixed(9),
      amountToken: Math.abs(tokenDelta).toFixed(9),
      timestamp: new Date(tx.blockTime ? tx.blockTime * 1000 : Date.now()),
      rawJson: sanitiseForJson(tx),
    });
  }

  // Also handle disappearing token balances (wallet previously held, now zero)
  for (const pre of preTokens) {
    if (pre.owner !== walletAddress) continue;
    const stillPresent = postTokens.some(
      (p) => p.mint === pre.mint && p.owner === walletAddress,
    );
    if (stillPresent) continue;

    const preAmt = parseFloat(pre.uiTokenAmount?.uiAmountString ?? '0');
    if (preAmt === 0) continue;

    events.push({
      walletAddress,
      signature,
      tokenMint: pre.mint,
      action: 'sell',
      amountSol: Math.abs(solDelta).toFixed(9),
      amountToken: preAmt.toFixed(9),
      timestamp: new Date(tx.blockTime ? tx.blockTime * 1000 : Date.now()),
      rawJson: sanitiseForJson(tx),
    });
  }

  // Pure SOL transfer (no token movements) — still record for wallet tracking
  if (events.length === 0 && Math.abs(solDelta) > 0.000_001) {
    events.push({
      walletAddress,
      signature,
      tokenMint: null,
      // SOL sent → interpreted as buy (spent); received → sell (proceeds)
      action: solDelta < 0 ? 'buy' : 'sell',
      amountSol: Math.abs(solDelta).toFixed(9),
      amountToken: null,
      timestamp: new Date(tx.blockTime ? tx.blockTime * 1000 : Date.now()),
      rawJson: sanitiseForJson(tx),
    });
  }

  return events;
}

/** Strip BigInt values so the object can be stored as JSON. */
function sanitiseForJson(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value, (_, v) =>
    typeof v === 'bigint' ? v.toString() : v,
  ));
}

// ─── per-wallet polling ───────────────────────────────────────────────────────

async function pollWallet(address: string): Promise<void> {
  const connection = getConnection();
  const pubkey = new PublicKey(address);

  let sigInfos;
  try {
    sigInfos = await connection.getSignaturesForAddress(pubkey, {
      limit: SIGNATURES_PER_WALLET,
    });
  } catch (err) {
    console.warn(`[poller] getSignaturesForAddress failed for ${address}:`, err);
    return;
  }

  if (sigInfos.length === 0) return;

  // Batch-check which signatures are already stored
  const sigs = sigInfos.map((s) => s.signature);
  const existing = await db
    .select({ sig: walletEvents.signature })
    .from(walletEvents)
    .where(inArray(walletEvents.signature, sigs));
  const knownSigs = new Set(existing.map((r) => r.sig));

  const newSigs = sigInfos.filter((s) => !knownSigs.has(s.signature));
  if (newSigs.length === 0) return;

  console.log(`[poller] ${address.slice(0, 8)}… — ${newSigs.length} new signature(s)`);

  for (const sigInfo of newSigs) {
    let tx: VersionedTransactionResponse | null = null;
    try {
      tx = await connection.getTransaction(sigInfo.signature, {
        maxSupportedTransactionVersion: 0,
      });
    } catch (err) {
      console.warn(`[poller] getTransaction failed (${sigInfo.signature.slice(0, 8)}…):`, err);
      continue;
    }

    if (!tx) continue;

    const events = parseTransaction(tx, address, sigInfo.signature);

    for (const event of events) {
      try {
        await db.insert(walletEvents).values(event).onConflictDoNothing();
        await redis.publish(REDIS_EVENT_CHANNEL, JSON.stringify({
          ...event,
          rawJson: undefined, // keep the pub/sub payload lightweight
        }));
        console.log(
          `[poller] recorded ${event.action.toUpperCase()} | ${event.amountSol} SOL | ` +
          `wallet ${event.walletAddress.slice(0, 8)}… | sig ${event.signature.slice(0, 8)}…`,
        );
      } catch (err) {
        console.error('[poller] DB insert error:', err);
      }
    }
  }
}

// ─── public API ──────────────────────────────────────────────────────────────

export async function pollWallets(): Promise<void> {
  const wallets = await db.select().from(walletWatchlist);

  if (wallets.length === 0) {
    console.log('[poller] wallet_watchlist is empty — run `npm run seed` first');
  }

  for (const wallet of wallets) {
    await pollWallet(wallet.address);
  }

  // Refresh heartbeat so /api/health can detect a live poller
  await redis
    .set(REDIS_HEARTBEAT_KEY, Date.now().toString(), 'EX', 60)
    .catch(() => {}); // non-fatal if Redis is down
}
