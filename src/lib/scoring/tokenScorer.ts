import { Connection, PublicKey } from '@solana/web3.js';
import { db } from '../../db';
import { walletEvents, holderCountSnapshots, tokens } from '../../db/schema';
import { eq, and, gte, lte, desc, lt, sql } from 'drizzle-orm';
import { redis } from '../redis';
import { getConnection } from '../solana';

const connection = getConnection();

const REDIS_TTL_SECONDS = 600; // 10 minutes

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface TokenScore {
  mint: string;
  symbol: string;
  name: string;
  decimals: number;
  holderCount: number;
  topHolderPct: number;
  liquidityScore: number;
  holderConcentrationRisk: 'safe' | 'moderate' | 'risky';
  tokenAge: number; // days
  mintAuthorityRevoked: boolean;
  freezeAuthorityActive: boolean;
  creatorAddress: string | null;
  creatorRugHistory: 'clean' | 'suspicious' | 'HARD_BLOCK' | 'unknown';
  holderGrowthAnomaly: boolean;
  ageVsVolumeAnomaly: boolean;
  safetyScore: number;
  safetyStatus: 'SAFE' | 'CAUTION' | 'RISKY' | 'IGNORE';
}

// ---------------------------------------------------------------------------
// Helius metadata
// ---------------------------------------------------------------------------

interface HeliusTokenMeta {
  account: string;
  onChainMetadata?: { metadata?: { name?: string; symbol?: string } };
  legacyMetadata?: { name?: string; symbol?: string; decimals?: number };
}

async function fetchHeliusMeta(mint: string): Promise<HeliusTokenMeta | null> {
  const apiKey = process.env.HELIUS_API_KEY;
  if (!apiKey) return null;
  try {
    const res = await fetch(
      `https://api.helius.xyz/v0/token-metadata?api-key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mintAccounts: [mint] }),
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as HeliusTokenMeta[];
    return data[0] ?? null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// On-chain mint authority / freeze authority (raw buffer parse, Token v1)
// ---------------------------------------------------------------------------

const TOKEN_PROGRAM_ID = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';

interface MintInfo {
  mintAuthority: string | null;
  freezeAuthority: string | null;
  decimals: number;
}

function parseMintBuffer(data: Buffer): MintInfo {
  // Layout: 4-byte coption + 32-byte pubkey + 8-byte supply + 1-byte decimals
  //         + 1-byte isInit + 4-byte coption + 32-byte pubkey = 82 bytes
  if (data.length < 82) {
    return { mintAuthority: null, freezeAuthority: null, decimals: 0 };
  }
  const mintAuthorityOption = data.readUInt32LE(0);
  const mintAuthority =
    mintAuthorityOption === 1 ? new PublicKey(data.subarray(4, 36)).toBase58() : null;
  const decimals = data[44];
  const freezeAuthorityOption = data.readUInt32LE(46);
  const freezeAuthority =
    freezeAuthorityOption === 1 ? new PublicKey(data.subarray(50, 82)).toBase58() : null;
  return { mintAuthority, decimals, freezeAuthority };
}

async function getMintInfo(mintAddress: string): Promise<MintInfo | null> {
  try {
    const pubkey = new PublicKey(mintAddress);
    const info = await connection.getAccountInfo(pubkey);
    if (!info || info.owner.toBase58() !== TOKEN_PROGRAM_ID) return null;
    return parseMintBuffer(Buffer.from(info.data));
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Holder count via RPC fallback (getTokenLargestAccounts → top 20)
// ---------------------------------------------------------------------------

async function getHolderDataRpc(
  mintAddress: string,
): Promise<{ holderCount: number; topHolderPct: number }> {
  try {
    const pubkey = new PublicKey(mintAddress);
    const [largestAccounts, supply] = await Promise.all([
      connection.getTokenLargestAccounts(pubkey),
      connection.getTokenSupply(pubkey),
    ]);

    const accounts = largestAccounts.value;
    const totalSupply = parseFloat(supply.value.uiAmountString ?? '0');
    const nonZero = accounts.filter((a) => (a.uiAmount ?? 0) > 0);
    const holderCount = nonZero.length;
    const topAmount = parseFloat(nonZero[0]?.uiAmountString ?? '0');
    const topHolderPct = totalSupply > 0 ? (topAmount / totalSupply) * 100 : 0;
    return { holderCount, topHolderPct };
  } catch {
    return { holderCount: 0, topHolderPct: 0 };
  }
}

// ---------------------------------------------------------------------------
// Token deployer (first tx fee payer)
// ---------------------------------------------------------------------------

async function getTokenDeployer(mintAddress: string): Promise<string | null> {
  try {
    const pubkey = new PublicKey(mintAddress);
    const sigs = await connection.getSignaturesForAddress(pubkey, { limit: 100 });
    if (sigs.length === 0) return null;
    const oldest = sigs[sigs.length - 1];
    const tx = await connection.getParsedTransaction(oldest.signature, {
      maxSupportedTransactionVersion: 0,
    });
    const keys = tx?.transaction.message.accountKeys;
    return keys?.[0]?.pubkey.toBase58() ?? null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Creator rug history — check wallet_events for tokens they deployed/traded
// that went silent within 7 days of first appearance
// ---------------------------------------------------------------------------

async function checkCreatorRugHistory(
  deployerAddress: string,
): Promise<'clean' | 'suspicious' | 'HARD_BLOCK' | 'unknown'> {
  try {
    // Find all tokens this deployer traded (proxy for tokens they're associated with)
    const deployerEvents = await db
      .select({ tokenMint: walletEvents.tokenMint, timestamp: walletEvents.timestamp })
      .from(walletEvents)
      .where(eq(walletEvents.walletAddress, deployerAddress));

    if (deployerEvents.length === 0) return 'unknown';

    const mintFirstSeen = new Map<string, Date>();
    for (const e of deployerEvents) {
      if (!e.tokenMint) continue;
      const existing = mintFirstSeen.get(e.tokenMint);
      if (!existing || e.timestamp < existing) mintFirstSeen.set(e.tokenMint, e.timestamp);
    }

    let rugCount = 0;
    let checkCount = 0;

    for (const [mint, firstSeen] of mintFirstSeen) {
      const sevenDaysAfter = new Date(firstSeen.getTime() + 7 * 24 * 60 * 60 * 1000);
      // Count events in the 7-day window
      const windowRows = await db
        .select({ c: sql<number>`count(*)` })
        .from(walletEvents)
        .where(
          and(
            eq(walletEvents.tokenMint, mint),
            gte(walletEvents.timestamp, firstSeen),
            lte(walletEvents.timestamp, sevenDaysAfter),
          ),
        );
      const windowCount = Number(windowRows[0]?.c ?? 0);

      // Count events AFTER the 7-day window
      const afterRows = await db
        .select({ c: sql<number>`count(*)` })
        .from(walletEvents)
        .where(
          and(
            eq(walletEvents.tokenMint, mint),
            gte(walletEvents.timestamp, sevenDaysAfter),
          ),
        );
      const afterCount = Number(afterRows[0]?.c ?? 0);

      if (windowCount > 0) {
        checkCount++;
        // Rug = had activity in first 7 days then went silent (< 10% continued activity)
        if (afterCount < windowCount * 0.1) rugCount++;
      }
    }

    if (checkCount === 0) return 'unknown';
    const rugRate = rugCount / checkCount;
    if (rugRate > 0.5) return 'HARD_BLOCK';
    if (rugRate > 0.25) return 'suspicious';
    return 'clean';
  } catch {
    return 'unknown';
  }
}

// ---------------------------------------------------------------------------
// Holder growth anomaly check (compare current vs 24h-ago snapshot)
// ---------------------------------------------------------------------------

async function checkHolderGrowthAnomaly(
  mint: string,
  currentHolderCount: number,
): Promise<boolean> {
  try {
    const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const rows = await db
      .select({ holderCount: holderCountSnapshots.holderCount })
      .from(holderCountSnapshots)
      .where(
        and(
          eq(holderCountSnapshots.tokenMint, mint),
          lt(holderCountSnapshots.recordedAt, twentyFourHoursAgo),
        ),
      )
      .orderBy(desc(holderCountSnapshots.recordedAt))
      .limit(1);

    if (rows.length === 0) return false; // no historical data yet
    const previous = rows[0].holderCount ?? 1;
    if (previous === 0) return false;
    const growthPct = ((currentHolderCount - previous) / previous) * 100;
    return growthPct > 500;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Age vs volume anomaly check
// ---------------------------------------------------------------------------

async function checkAgeVsVolumeAnomaly(mint: string, tokenAgeDays: number): Promise<boolean> {
  if (tokenAgeDays > 2) return false; // only check tokens < 48h old

  const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const rows = await db
    .select({ amountSol: walletEvents.amountSol })
    .from(walletEvents)
    .where(
      and(eq(walletEvents.tokenMint, mint), gte(walletEvents.timestamp, twentyFourHoursAgo)),
    );

  const totalSol = rows.reduce((s, r) => s + parseFloat(r.amountSol), 0);
  // Flag if 24h volume > threshold (5000 SOL ≈ $500k at $100/SOL)
  const threshold = parseFloat(process.env.VOLUME_ANOMALY_THRESHOLD_SOL ?? '5000');
  return totalSol > threshold;
}

// ---------------------------------------------------------------------------
// Liquidity score from holder count
// ---------------------------------------------------------------------------

function computeLiquidityScore(holderCount: number): number {
  if (holderCount < 10) return 5;
  if (holderCount < 100) return 10 + ((holderCount - 10) / 90) * 30;
  if (holderCount < 500) return 40 + ((holderCount - 100) / 400) * 30;
  if (holderCount < 2000) return 70 + ((holderCount - 500) / 1500) * 20;
  return Math.min(100, 90 + ((holderCount - 2000) / 5000) * 10);
}

// ---------------------------------------------------------------------------
// Token age from our DB or wallet_events first appearance
// ---------------------------------------------------------------------------

async function getTokenAgeDays(mint: string): Promise<number> {
  try {
    // Check tokens table
    const tokenRow = await db
      .select({ createdAt: tokens.createdAt })
      .from(tokens)
      .where(eq(tokens.mint, mint))
      .limit(1);

    if (tokenRow.length > 0) {
      const ageMs = Date.now() - tokenRow[0].createdAt.getTime();
      return ageMs / (1000 * 60 * 60 * 24);
    }

    // Fall back to first wallet_event for this token
    const firstEvent = await db
      .select({ timestamp: walletEvents.timestamp })
      .from(walletEvents)
      .where(eq(walletEvents.tokenMint, mint))
      .orderBy(walletEvents.timestamp)
      .limit(1);

    if (firstEvent.length > 0) {
      const ageMs = Date.now() - firstEvent[0].timestamp.getTime();
      return ageMs / (1000 * 60 * 60 * 24);
    }
  } catch {
    // ignore
  }
  return 30; // unknown age, assume 30 days
}

// ---------------------------------------------------------------------------
// Store holder count snapshot
// ---------------------------------------------------------------------------

async function storeHolderSnapshot(mint: string, holderCount: number): Promise<void> {
  try {
    await db.insert(holderCountSnapshots).values({ tokenMint: mint, holderCount });
  } catch {
    // non-fatal
  }
}

// ---------------------------------------------------------------------------
// Mock data for devnet / missing Helius key
// ---------------------------------------------------------------------------

const MOCK_TOKEN_DATA = {
  holderCount: 150,
  topHolderPct: 12,
  liquidityScore: 65,
  symbol: 'MOCK',
  name: 'Mock Token',
  decimals: 9,
};

// ---------------------------------------------------------------------------
// Main scoring function
// ---------------------------------------------------------------------------

export async function scoreToken(mint: string): Promise<TokenScore> {
  const cacheKey = `token_score:${mint}`;
  const useMock = process.env.USE_MOCK_TOKEN_DATA === 'true';

  // Redis cache check
  try {
    const cached = await redis.get(cacheKey);
    if (cached) return JSON.parse(cached) as TokenScore;
  } catch {
    // Redis unavailable — continue
  }

  // --- Metadata ---
  const heliusMeta = useMock ? null : await fetchHeliusMeta(mint);
  const symbol =
    heliusMeta?.onChainMetadata?.metadata?.symbol ??
    heliusMeta?.legacyMetadata?.symbol ??
    (useMock ? MOCK_TOKEN_DATA.symbol : 'UNKNOWN');
  const name =
    heliusMeta?.onChainMetadata?.metadata?.name ??
    heliusMeta?.legacyMetadata?.name ??
    (useMock ? MOCK_TOKEN_DATA.name : 'Unknown Token');

  // --- Mint info (on-chain) ---
  const mintInfo = useMock ? null : await getMintInfo(mint);
  const decimals = mintInfo?.decimals ?? heliusMeta?.legacyMetadata?.decimals ?? (useMock ? MOCK_TOKEN_DATA.decimals : 9);
  const mintAuthorityRevoked = mintInfo ? mintInfo.mintAuthority === null : !useMock;
  const freezeAuthorityActive = mintInfo ? mintInfo.freezeAuthority !== null : false;

  // --- Holder data ---
  let holderCount: number;
  let topHolderPct: number;
  let liquidityScore: number;

  if (useMock || !process.env.HELIUS_API_KEY) {
    holderCount = MOCK_TOKEN_DATA.holderCount;
    topHolderPct = MOCK_TOKEN_DATA.topHolderPct;
    liquidityScore = MOCK_TOKEN_DATA.liquidityScore;
  } else {
    const holderData = await getHolderDataRpc(mint);
    holderCount = holderData.holderCount;
    topHolderPct = holderData.topHolderPct;
    liquidityScore = computeLiquidityScore(holderCount);
  }

  const holderConcentrationRisk: 'safe' | 'moderate' | 'risky' =
    topHolderPct < 20 ? 'safe' : topHolderPct < 50 ? 'moderate' : 'risky';

  // --- Token age ---
  const tokenAge = await getTokenAgeDays(mint);

  // --- Creator rug history ---
  const creatorAddress = useMock ? null : await getTokenDeployer(mint);
  const creatorRugHistory =
    creatorAddress && !useMock
      ? await checkCreatorRugHistory(creatorAddress)
      : 'unknown';

  // Immediate hard block
  if (creatorRugHistory === 'HARD_BLOCK') {
    const score: TokenScore = {
      mint,
      symbol,
      name,
      decimals,
      holderCount,
      topHolderPct,
      liquidityScore,
      holderConcentrationRisk,
      tokenAge,
      mintAuthorityRevoked,
      freezeAuthorityActive,
      creatorAddress,
      creatorRugHistory: 'HARD_BLOCK',
      holderGrowthAnomaly: false,
      ageVsVolumeAnomaly: false,
      safetyScore: 0,
      safetyStatus: 'IGNORE',
    };
    await redis.set(cacheKey, JSON.stringify(score), 'EX', REDIS_TTL_SECONDS).catch(() => {});
    return score;
  }

  // --- Store holder snapshot for future growth checks ---
  if (!useMock) await storeHolderSnapshot(mint, holderCount);

  // --- Anomaly checks ---
  const [holderGrowthAnomaly, ageVsVolumeAnomaly] = await Promise.all([
    useMock ? Promise.resolve(false) : checkHolderGrowthAnomaly(mint, holderCount),
    checkAgeVsVolumeAnomaly(mint, tokenAge),
  ]);

  // --- Safety score ---
  let safetyScore = 100;
  if (!mintAuthorityRevoked) safetyScore -= 40;
  if (freezeAuthorityActive) safetyScore -= 20;
  if (holderGrowthAnomaly) safetyScore -= 15;
  if (ageVsVolumeAnomaly) safetyScore -= 10;
  safetyScore = Math.max(0, safetyScore);

  const safetyStatus: 'SAFE' | 'CAUTION' | 'RISKY' | 'IGNORE' =
    safetyScore >= 80 ? 'SAFE' : safetyScore >= 50 ? 'CAUTION' : 'RISKY';

  const result: TokenScore = {
    mint,
    symbol,
    name,
    decimals,
    holderCount,
    topHolderPct,
    liquidityScore,
    holderConcentrationRisk,
    tokenAge,
    mintAuthorityRevoked,
    freezeAuthorityActive,
    creatorAddress,
    creatorRugHistory,
    holderGrowthAnomaly,
    ageVsVolumeAnomaly,
    safetyScore,
    safetyStatus,
  };

  await redis.set(cacheKey, JSON.stringify(result), 'EX', REDIS_TTL_SECONDS).catch(() => {});
  return result;
}
