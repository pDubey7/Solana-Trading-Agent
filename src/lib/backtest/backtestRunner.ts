import { db } from '../../db';
import { walletEvents, walletScores, backtestResults } from '../../db/schema';
import { eq, and, gte, lte } from 'drizzle-orm';
import { scoreToken } from '../scoring/tokenScorer';
import { analyzeVolume } from '../scoring/volumeAnalyzer';
import { determineStrategy } from '../../agents/strategyAgent';
import { assessRisk } from '../../agents/riskAgent';
import { getMockSolPrice, resetMockPrice } from '../mockPrices';
import type { AnalystResult, ScoutCandidate } from '../../agents/types';

export interface BacktestParams {
  walletAddress: string;
  startDate: Date;
  endDate: Date;
}

export interface TradeLogEntry {
  token: string;
  action: 'buy' | 'sell';
  sizeSol: number;
  pnlSol: number;
  agentAction: string;
  agentPnl: number;
}

export interface BacktestOutput {
  totalTrades: number;
  winRate: number;
  totalPnlSol: number;
  totalPnlUsd: number;
  sharpeRatio: number;
  maxDrawdownPct: number;
  agentPnl: number;
  walletPnl: number;
  outperformancePct: number;
  tradeLog: TradeLogEntry[];
}

interface VirtualPosition {
  sizeSol: number;
  entryPriceUsd: number;
}

// ── Statistics helpers ─────────────────────────────────────────────────────

function calcSharpe(returns: number[]): number {
  if (returns.length < 2) return 0;
  const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
  const variance = returns.reduce((sum, r) => sum + (r - mean) ** 2, 0) / returns.length;
  const stddev = Math.sqrt(variance);
  if (stddev === 0) return 0;
  return (mean / stddev) * Math.sqrt(252);
}

function calcMaxDrawdown(balanceHistory: number[]): number {
  if (balanceHistory.length === 0) return 0;
  let peak = balanceHistory[0];
  let maxDD = 0;
  for (const balance of balanceHistory) {
    if (balance > peak) peak = balance;
    const dd = peak > 0 ? (peak - balance) / peak : 0;
    if (dd > maxDD) maxDD = dd;
  }
  return maxDD * 100;
}

// ── Wallet PnL: estimate from raw events ──────────────────────────────────

function calcWalletPnl(events: Array<{ tokenMint: string | null; action: string; amountSol: string }>): number {
  const buys = new Map<string, number>();
  const sells = new Map<string, number>();

  for (const e of events) {
    if (!e.tokenMint) continue;
    const sol = parseFloat(e.amountSol);
    if (e.action === 'buy') buys.set(e.tokenMint, (buys.get(e.tokenMint) ?? 0) + sol);
    else sells.set(e.tokenMint, (sells.get(e.tokenMint) ?? 0) + sol);
  }

  let pnl = 0;
  for (const [mint, sellAmt] of sells) {
    pnl += sellAmt - (buys.get(mint) ?? 0);
  }
  return pnl;
}

// ── Group PnL by day for Sharpe ratio ─────────────────────────────────────

function dailyReturns(tradeLog: TradeLogEntry[]): number[] {
  const byDay = new Map<string, number>();
  for (const t of tradeLog) {
    if (t.agentPnl === 0) continue;
    // We don't have timestamps in tradeLog, so use sequential "days"
    // (each trade is treated as one trading period)
    byDay.set(String(byDay.size), t.agentPnl);
  }
  return Array.from(byDay.values());
}

// ── Main runner ────────────────────────────────────────────────────────────

export async function runBacktest(params: BacktestParams): Promise<BacktestOutput> {
  resetMockPrice();

  const events = await db
    .select()
    .from(walletEvents)
    .where(
      and(
        eq(walletEvents.walletAddress, params.walletAddress),
        gte(walletEvents.timestamp, params.startDate),
        lte(walletEvents.timestamp, params.endDate),
      ),
    )
    .orderBy(walletEvents.timestamp);

  const scoreRows = await db
    .select()
    .from(walletScores)
    .where(eq(walletScores.walletAddress, params.walletAddress))
    .limit(1);
  const walletScore = scoreRows[0] ?? null;

  const openPositions = new Map<string, VirtualPosition>();
  const tradeLog: TradeLogEntry[] = [];
  const balanceHistory: number[] = [10]; // start at 10 SOL
  let virtualBalance = 10;
  let todayPnlSol = 0;
  let agentPnl = 0;

  for (const event of events) {
    if (!event.tokenMint) continue;

    const sizeSol = parseFloat(event.amountSol);

    if (event.action === 'buy') {
      let agentAction = 'IGNORE';
      let agentTradePnl = 0;

      try {
        const [tokenScore, volumeAnalysis] = await Promise.all([
          scoreToken(event.tokenMint),
          analyzeVolume(event.tokenMint),
        ]);

        // Hard gates (mirrors orchestrator logic)
        const lowAlpha = (walletScore ? parseFloat(walletScore.alphaScore ?? '0') : 0) < 35;
        if (!lowAlpha && tokenScore.safetyScore >= 40 && tokenScore.mintAuthorityRevoked && tokenScore.liquidityScore >= 20) {
          const candidate: ScoutCandidate = {
            eventId: event.id,
            walletAddress: event.walletAddress,
            tokenMint: event.tokenMint,
            amountSol: sizeSol,
            timestamp: event.timestamp,
            alphaScore: walletScore ? parseFloat(walletScore.alphaScore ?? '0') : 0,
            walletWinRate: walletScore ? parseFloat(walletScore.winRate ?? '0') : 0,
            tradeCount: walletScore?.tradeCount ?? 0,
            riskTier: walletScore?.riskTier ?? 'unknown',
            avgPnlSol: walletScore ? parseFloat(walletScore.avgPnlSol ?? '0') : 0,
          };

          const analystResult: AnalystResult = {
            candidate,
            tokenScore,
            volumeAnalysis,
            riskScore: (tokenScore.safetyScore + tokenScore.liquidityScore) / 2,
            summary: 'backtest_synthetic',
            flags: [],
            analystInputTokens: 0,
            analystOutputTokens: 0,
          };

          const strategy = await determineStrategy(analystResult, {
            skipAI: true,
            simulatedOpenPositions: openPositions.size,
          });

          const risk = await assessRisk(strategy, {
            openPositionCount: openPositions.size,
            todayPnlSol,
          });

          agentAction = strategy.action;

          if (risk.approved && strategy.action === 'BUY' && virtualBalance >= risk.finalSizeSol) {
            const entryPriceUsd = getMockSolPrice();
            openPositions.set(event.tokenMint, {
              sizeSol: risk.finalSizeSol,
              entryPriceUsd,
            });
            virtualBalance -= risk.finalSizeSol;
          }
        }
      } catch {
        // Scoring failure — treat as IGNORE
      }

      tradeLog.push({ token: event.tokenMint, action: 'buy', sizeSol, pnlSol: 0, agentAction, agentPnl: agentTradePnl });
      balanceHistory.push(virtualBalance);
    } else {
      // Sell event — close our virtual position if we have one
      const pos = openPositions.get(event.tokenMint);
      let agentTradePnl = 0;
      const agentAction = pos ? 'SELL' : 'IGNORE';

      if (pos) {
        const exitPriceUsd = getMockSolPrice();
        const pnlUsd = (exitPriceUsd - pos.entryPriceUsd) * pos.sizeSol;
        agentTradePnl = pnlUsd / exitPriceUsd;

        virtualBalance += pos.sizeSol + agentTradePnl;
        agentPnl += agentTradePnl;
        todayPnlSol += agentTradePnl;
        openPositions.delete(event.tokenMint);
        balanceHistory.push(virtualBalance);
      }

      tradeLog.push({
        token: event.tokenMint,
        action: 'sell',
        sizeSol,
        pnlSol: agentTradePnl,
        agentAction,
        agentPnl: agentTradePnl,
      });
    }
  }

  // Close any remaining open positions at current mock price
  for (const [mint, pos] of openPositions) {
    const exitPriceUsd = getMockSolPrice();
    const pnlUsd = (exitPriceUsd - pos.entryPriceUsd) * pos.sizeSol;
    const tradePnl = pnlUsd / exitPriceUsd;
    virtualBalance += pos.sizeSol + tradePnl;
    agentPnl += tradePnl;
    tradeLog.push({ token: mint, action: 'sell', sizeSol: pos.sizeSol, pnlSol: tradePnl, agentAction: 'SELL_FORCED', agentPnl: tradePnl });
    balanceHistory.push(virtualBalance);
  }

  const completedAgentTrades = tradeLog.filter((t) => t.agentAction !== 'IGNORE' && t.pnlSol !== 0);
  const winningTrades = completedAgentTrades.filter((t) => t.agentPnl > 0);
  const winRate = completedAgentTrades.length > 0 ? winningTrades.length / completedAgentTrades.length : 0;
  const totalPnlSol = agentPnl;
  const finalPrice = getMockSolPrice();
  const totalPnlUsd = totalPnlSol * finalPrice;
  const walletPnl = calcWalletPnl(events);
  const outperformancePct = walletPnl !== 0 ? ((agentPnl - walletPnl) / Math.abs(walletPnl)) * 100 : 0;
  const sharpeRatio = calcSharpe(dailyReturns(tradeLog));
  const maxDrawdownPct = calcMaxDrawdown(balanceHistory);

  const result: BacktestOutput = {
    totalTrades: completedAgentTrades.length,
    winRate,
    totalPnlSol,
    totalPnlUsd,
    sharpeRatio,
    maxDrawdownPct,
    agentPnl,
    walletPnl,
    outperformancePct,
    tradeLog,
  };

  // Persist result
  try {
    await db.insert(backtestResults).values({
      walletAddress: params.walletAddress,
      startDate: params.startDate,
      endDate: params.endDate,
      totalTrades: result.totalTrades,
      winRate: winRate.toFixed(4),
      totalPnlSol: totalPnlSol.toFixed(9),
      totalPnlUsd: totalPnlUsd.toFixed(6),
      sharpeRatio: sharpeRatio.toFixed(6),
      maxDrawdownPct: maxDrawdownPct.toFixed(4),
      agentPnl: agentPnl.toFixed(9),
      walletPnl: walletPnl.toFixed(9),
      outperformancePct: outperformancePct.toFixed(4),
      tradeLog: tradeLog as unknown as Record<string, unknown>[],
    });
  } catch (err) {
    console.error('[backtest] failed to persist result:', err);
  }

  return result;
}
