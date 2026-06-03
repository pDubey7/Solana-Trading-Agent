import {
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  sendAndConfirmTransaction,
} from '@solana/web3.js';
import bs58 from 'bs58';
import { db } from '../../db';
import { paperTrades, openPositions } from '../../db/schema';
import { eq, and } from 'drizzle-orm';
import { redis } from '../redis';
import { getMockSolPrice } from '../mockPrices';
import { getConnection } from '../solana';

// Devnet system program address acts as a burn/no-op target for swap simulation
const BURN_ADDRESS = new PublicKey('11111111111111111111111111111111');
export const PAPER_BALANCE_KEY = 'paper:balance:sol';
export const INITIAL_BALANCE_SOL = 10;

export type ExecutionMode = 'dry' | 'paper' | 'live';

export interface ExecuteParams {
  decisionId?: number;
  action: 'BUY' | 'SELL';
  tokenMint: string;
  sizeSol: number;
  walletAddress: string;
  positionId?: number; // required for manual SELL
}

export interface ExecuteResult {
  mode: ExecutionMode;
  success: boolean;
  signature?: string;
  entryPriceUsd?: number;
  exitPriceUsd?: number;
  pnlSol?: number;
  pnlUsd?: number;
  balanceSol?: number;
  skipped?: boolean;
  error?: string;
}

export function getExecutionMode(): ExecutionMode {
  const raw = (process.env.EXECUTION_MODE ?? 'paper').toLowerCase();
  if (raw === 'dry' || raw === 'paper' || raw === 'live') return raw;
  return 'paper';
}

export async function getVirtualBalance(): Promise<number> {
  const val = await redis.get(PAPER_BALANCE_KEY);
  return val !== null ? parseFloat(val) : INITIAL_BALANCE_SOL;
}

async function setVirtualBalance(sol: number): Promise<void> {
  await redis.set(PAPER_BALANCE_KEY, sol.toFixed(9));
}

// ── Paper trade record helpers ─────────────────────────────────────────────

async function upsertPaperTrade(
  params: ExecuteParams,
  entryPriceUsd: number,
): Promise<void> {
  if (params.decisionId) {
    // Update existing record created by orchestrator, add price info
    const updated = await db
      .update(paperTrades)
      .set({ entryPriceUsd: entryPriceUsd.toFixed(6), status: 'open' })
      .where(
        and(
          eq(paperTrades.decisionId, params.decisionId),
          eq(paperTrades.status, 'open'),
        ),
      )
      .returning({ id: paperTrades.id });

    if (updated.length > 0) return; // existing record updated
  }

  // No existing record — insert fresh
  await db.insert(paperTrades).values({
    decisionId: params.decisionId,
    walletAddress: params.walletAddress,
    tokenMint: params.tokenMint,
    action: 'buy',
    sizeSol: params.sizeSol.toFixed(9),
    entryPriceUsd: entryPriceUsd.toFixed(6),
    status: 'open',
  });
}

async function upsertOpenPosition(
  params: ExecuteParams,
  entryPriceUsd: number,
): Promise<void> {
  // Try updating if record already exists from orchestrator
  if (params.decisionId) {
    const updated = await db
      .update(openPositions)
      .set({ entryPriceUsd: entryPriceUsd.toFixed(6) })
      .where(
        and(
          eq(openPositions.entryDecisionId, params.decisionId),
          eq(openPositions.isOpen, true),
        ),
      )
      .returning({ id: openPositions.id });

    if (updated.length > 0) return;
  }

  await db.insert(openPositions).values({
    walletAddress: params.walletAddress,
    tokenMint: params.tokenMint,
    entryDecisionId: params.decisionId,
    entrySizeSol: params.sizeSol.toFixed(9),
    entryPriceUsd: entryPriceUsd.toFixed(6),
  });
}

// ── BUY execution ──────────────────────────────────────────────────────────

async function paperBuy(params: ExecuteParams): Promise<ExecuteResult> {
  const balance = await getVirtualBalance();
  if (balance < params.sizeSol) {
    return { mode: 'paper', success: false, error: 'insufficient_balance' };
  }

  const entryPriceUsd = getMockSolPrice();
  await setVirtualBalance(balance - params.sizeSol);
  await upsertPaperTrade(params, entryPriceUsd);
  await upsertOpenPosition(params, entryPriceUsd);

  const newBalance = await getVirtualBalance();
  console.log(
    `[execution:paper] BUY ${params.sizeSol} SOL of ${params.tokenMint.slice(0, 8)}… @ $${entryPriceUsd.toFixed(2)} | balance: ${newBalance.toFixed(4)} SOL`,
  );
  return { mode: 'paper', success: true, entryPriceUsd, balanceSol: newBalance };
}

// ── SELL / close execution ─────────────────────────────────────────────────

async function paperSell(params: ExecuteParams): Promise<ExecuteResult> {
  if (!params.positionId) {
    return { mode: 'paper', success: false, error: 'positionId required for SELL' };
  }

  const positions = await db
    .select()
    .from(openPositions)
    .where(and(eq(openPositions.id, params.positionId), eq(openPositions.isOpen, true)))
    .limit(1);

  if (!positions[0]) {
    return { mode: 'paper', success: false, error: 'position_not_found_or_already_closed' };
  }

  const pos = positions[0];
  const sizeSol = parseFloat(pos.entrySizeSol);
  const exitPriceUsd = getMockSolPrice();
  const entryPriceUsd = pos.entryPriceUsd ? parseFloat(pos.entryPriceUsd) : exitPriceUsd;
  const pnlUsd = (exitPriceUsd - entryPriceUsd) * sizeSol;
  const pnlSol = pnlUsd / exitPriceUsd;

  await db
    .update(openPositions)
    .set({ isOpen: false })
    .where(eq(openPositions.id, params.positionId));

  // Update the paper_trade that belongs to the same decision
  if (pos.entryDecisionId) {
    await db
      .update(paperTrades)
      .set({
        status: 'closed',
        exitPriceUsd: exitPriceUsd.toFixed(6),
        pnlSol: pnlSol.toFixed(9),
        pnlUsd: pnlUsd.toFixed(6),
        closedAt: new Date(),
      })
      .where(
        and(
          eq(paperTrades.decisionId, pos.entryDecisionId),
          eq(paperTrades.status, 'open'),
        ),
      );
  }

  const balance = await getVirtualBalance();
  await setVirtualBalance(balance + sizeSol + pnlSol);
  const newBalance = await getVirtualBalance();

  console.log(
    `[execution:paper] SELL pos#${params.positionId} ${params.tokenMint.slice(0, 8)}… pnlSol=${pnlSol.toFixed(6)} | balance: ${newBalance.toFixed(4)} SOL`,
  );
  return { mode: 'paper', success: true, exitPriceUsd, pnlSol, pnlUsd, balanceSol: newBalance };
}

// ── Live (Devnet) execution ────────────────────────────────────────────────

async function liveExecute(params: ExecuteParams): Promise<ExecuteResult> {
  const rpcUrl = process.env.SOLANA_RPC_URL ?? 'https://api.devnet.solana.com';
  if (rpcUrl.toLowerCase().includes('mainnet')) {
    throw new Error(
      'MAINNET BLOCKED: SOLANA_RPC_URL contains "mainnet". Only Devnet is supported.',
    );
  }

  const privateKeyB58 = process.env.TRADING_WALLET_PRIVATE_KEY;
  if (!privateKeyB58) {
    console.warn(
      '[execution:live] TRADING_WALLET_PRIVATE_KEY not set — falling back to paper mode',
    );
    return params.action === 'BUY' ? paperBuy(params) : paperSell(params);
  }

  let keypair: Keypair;
  try {
    keypair = Keypair.fromSecretKey(bs58.decode(privateKeyB58));
  } catch {
    console.warn('[execution:live] Invalid TRADING_WALLET_PRIVATE_KEY — falling back to paper mode');
    return params.action === 'BUY' ? paperBuy(params) : paperSell(params);
  }

  if (params.action === 'SELL') {
    // Devnet close: just do the paper accounting, no on-chain swap needed
    return paperSell(params);
  }

  // Simulate a swap by sending a tiny SOL transfer to the system program (burn)
  const lamports = Math.max(1, Math.floor(params.sizeSol * 1e9 * 0.001));
  const tx = new Transaction().add(
    SystemProgram.transfer({
      fromPubkey: keypair.publicKey,
      toPubkey: BURN_ADDRESS,
      lamports,
    }),
  );

  const connection = getConnection();
  const signature = await sendAndConfirmTransaction(connection, tx, [keypair]);

  const entryPriceUsd = getMockSolPrice();
  console.log(
    `DEVNET SIMULATED SWAP: ${params.sizeSol} SOL for ${params.tokenMint} | sig: ${signature.slice(0, 16)}…`,
  );

  // Record in paper books too so balance / positions are tracked
  const balance = await getVirtualBalance();
  if (balance >= params.sizeSol) {
    await setVirtualBalance(balance - params.sizeSol);
    await upsertPaperTrade(params, entryPriceUsd);
    await upsertOpenPosition(params, entryPriceUsd);
  }

  const newBalance = await getVirtualBalance();
  return { mode: 'live', success: true, signature, entryPriceUsd, balanceSol: newBalance };
}

// ── Public entry point ─────────────────────────────────────────────────────

export async function execute(params: ExecuteParams): Promise<ExecuteResult> {
  const mode = getExecutionMode();

  if (mode === 'dry') {
    console.log(
      `[execution:dry] ${params.action} ${params.sizeSol} SOL for ${params.tokenMint.slice(0, 8)}…`,
    );
    return { mode: 'dry', success: true };
  }

  try {
    if (mode === 'live') return await liveExecute(params);

    return params.action === 'BUY' ? paperBuy(params) : paperSell(params);
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    console.error('[execution] error:', error);
    return { mode, success: false, error };
  }
}
