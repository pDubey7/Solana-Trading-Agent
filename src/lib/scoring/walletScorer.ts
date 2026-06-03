import { db } from '../../db';
import { walletEvents, walletScores, walletWatchlist } from '../../db/schema';
import { eq, and, isNotNull, desc } from 'drizzle-orm';

export interface MatchedTrade {
  tokenMint: string;
  buyAmountSol: number;
  buyAmountToken: number;
  sellAmountSol: number;
  sellAmountToken: number;
  buyTimestamp: Date;
  sellTimestamp: Date;
  pnl: number;
  buyPrice: number;
  sellPrice: number;
}

export interface WalletScoreResult {
  walletAddress: string;
  winRate: number;
  avgPnlSol: number;
  tradeCount: number;
  avgPositionSizeSol: number;
  lastActiveAt: Date | null;
  riskTier: 'low' | 'medium' | 'high';
  earlyEntryScore: number;
  consistencyScore: number;
  sizingIntelligence: number;
  exitQuality: number;
  alphaScore: number;
}

function matchTrades(events: Array<{
  tokenMint: string | null;
  action: string;
  amountSol: string;
  amountToken: string | null;
  timestamp: Date;
}>): MatchedTrade[] {
  const sorted = [...events].sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
  const buyQueues = new Map<string, typeof sorted>();
  const trades: MatchedTrade[] = [];

  for (const event of sorted) {
    const mint = event.tokenMint ?? '__unknown__';
    if (event.action === 'buy') {
      if (!buyQueues.has(mint)) buyQueues.set(mint, []);
      buyQueues.get(mint)!.push(event);
    } else if (event.action === 'sell') {
      const queue = buyQueues.get(mint);
      if (!queue || queue.length === 0) continue;
      const buyEvent = queue.shift()!;

      const buyAmountSol = parseFloat(buyEvent.amountSol);
      const buyAmountToken = parseFloat(buyEvent.amountToken ?? '1');
      const sellAmountSol = parseFloat(event.amountSol);
      const sellAmountToken = parseFloat(event.amountToken ?? '1');

      const buyPrice = buyAmountToken > 0 ? buyAmountSol / buyAmountToken : 0;
      const sellPrice = sellAmountToken > 0 ? sellAmountSol / sellAmountToken : 0;

      trades.push({
        tokenMint: mint,
        buyAmountSol,
        buyAmountToken,
        sellAmountSol,
        sellAmountToken,
        buyTimestamp: buyEvent.timestamp,
        sellTimestamp: event.timestamp,
        pnl: sellAmountSol - buyAmountSol,
        buyPrice,
        sellPrice,
      });
    }
  }

  return trades;
}

function getISOWeekKey(date: Date): string {
  const d = new Date(date);
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((d.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function pearsonCorrelation(x: number[], y: number[]): number {
  const n = x.length;
  if (n < 2) return 0;
  const sumX = x.reduce((a, b) => a + b, 0);
  const sumY = y.reduce((a, b) => a + b, 0);
  const sumXY = x.reduce((s, xi, i) => s + xi * y[i], 0);
  const sumX2 = x.reduce((s, xi) => s + xi * xi, 0);
  const sumY2 = y.reduce((s, yi) => s + yi * yi, 0);
  const num = n * sumXY - sumX * sumY;
  const den = Math.sqrt((n * sumX2 - sumX ** 2) * (n * sumY2 - sumY ** 2));
  return den === 0 ? 0 : num / den;
}

async function computeEarlyEntryScore(trades: MatchedTrade[]): Promise<number> {
  const winning = trades.filter((t) => t.pnl > 0 && t.buyAmountToken > 0);
  if (winning.length === 0) return 50;

  const mintSet = [...new Set(winning.map((t) => t.tokenMint))];
  const allBuysByMint = new Map<string, number[]>();

  for (const mint of mintSet) {
    const rows = await db
      .select({ amountSol: walletEvents.amountSol, amountToken: walletEvents.amountToken })
      .from(walletEvents)
      .where(
        and(
          eq(walletEvents.tokenMint, mint),
          eq(walletEvents.action, 'buy'),
          isNotNull(walletEvents.amountToken),
        ),
      );
    const prices = rows
      .map((r) => {
        const tok = parseFloat(r.amountToken ?? '1');
        return tok > 0 ? parseFloat(r.amountSol) / tok : 0;
      })
      .filter((p) => p > 0)
      .sort((a, b) => a - b);
    allBuysByMint.set(mint, prices);
  }

  const scores: number[] = [];
  for (const trade of winning) {
    const prices = allBuysByMint.get(trade.tokenMint) ?? [];
    if (prices.length < 2) {
      scores.push(75);
      continue;
    }
    const rank = prices.filter((p) => p <= trade.buyPrice).length;
    const percentile = (rank / prices.length) * 100;
    // bottom 20% = 100 pts, top 50% = 0 pts, linear between
    let score: number;
    if (percentile <= 20) score = 100;
    else if (percentile >= 50) score = 0;
    else score = ((50 - percentile) / 30) * 100;
    scores.push(score);
  }

  return scores.reduce((a, b) => a + b, 0) / scores.length;
}

function computeConsistencyScore(trades: MatchedTrade[]): number {
  if (trades.length === 0) return 0;

  const weeklyPnl = new Map<string, number[]>();
  for (const trade of trades) {
    const key = getISOWeekKey(trade.sellTimestamp);
    if (!weeklyPnl.has(key)) weeklyPnl.set(key, []);
    weeklyPnl.get(key)!.push(trade.pnl);
  }

  const totals = [...weeklyPnl.values()].map((pnls) => pnls.reduce((a, b) => a + b, 0));
  const profitableWeeks = totals.filter((t) => t > 0).length;
  const consistency = (profitableWeeks / totals.length) * 100;

  const mean = totals.reduce((a, b) => a + b, 0) / totals.length;
  if (mean === 0) return Math.max(0, consistency);

  const variance = totals.reduce((s, t) => s + (t - mean) ** 2, 0) / totals.length;
  const stddev = Math.sqrt(variance);
  const penalty = (stddev / Math.abs(mean)) * 20;

  return Math.max(0, consistency - penalty);
}

function computeSizingIntelligence(trades: MatchedTrade[]): number {
  if (trades.length < 2) return 50;
  const x = trades.map((t) => t.buyAmountSol);
  const y = trades.map((t) => t.pnl);
  const r = pearsonCorrelation(x, y);
  return ((r + 1) / 2) * 100;
}

async function computeExitQuality(trades: MatchedTrade[]): Promise<number> {
  if (trades.length === 0) return 50;

  const mintSet = [...new Set(trades.map((t) => t.tokenMint))];
  const peakSellPriceByMint = new Map<string, number>();

  for (const mint of mintSet) {
    const rows = await db
      .select({ amountSol: walletEvents.amountSol, amountToken: walletEvents.amountToken })
      .from(walletEvents)
      .where(
        and(
          eq(walletEvents.tokenMint, mint),
          eq(walletEvents.action, 'sell'),
          isNotNull(walletEvents.amountToken),
        ),
      );
    const prices = rows
      .map((r) => {
        const tok = parseFloat(r.amountToken ?? '1');
        return tok > 0 ? parseFloat(r.amountSol) / tok : 0;
      })
      .filter((p) => p > 0);
    const peak = prices.length > 0 ? Math.max(...prices) : 0;
    peakSellPriceByMint.set(mint, peak);
  }

  const scores: number[] = [];
  for (const trade of trades) {
    const peak = peakSellPriceByMint.get(trade.tokenMint) ?? 0;
    if (peak === 0 || trade.sellAmountToken === 0) {
      scores.push(75);
      continue;
    }
    scores.push(Math.min(100, (trade.sellPrice / peak) * 100));
  }

  return scores.reduce((a, b) => a + b, 0) / scores.length;
}

export async function computeWalletScore(walletAddress: string): Promise<WalletScoreResult> {
  const events = await db
    .select()
    .from(walletEvents)
    .where(eq(walletEvents.walletAddress, walletAddress))
    .orderBy(desc(walletEvents.timestamp));

  const tradeCount = events.length;
  const lastActiveAt = events.length > 0 ? events[0].timestamp : null;
  const avgPositionSizeSol =
    tradeCount > 0
      ? events.reduce((s, e) => s + parseFloat(e.amountSol), 0) / tradeCount
      : 0;

  const matched = matchTrades(events);

  const wins = matched.filter((t) => t.pnl > 0).length;
  const winRate = matched.length > 0 ? wins / matched.length : 0;
  const avgPnlSol =
    matched.length > 0 ? matched.reduce((s, t) => s + t.pnl, 0) / matched.length : 0;

  const [earlyEntryScore, exitQuality] = await Promise.all([
    computeEarlyEntryScore(matched),
    computeExitQuality(matched),
  ]);

  const consistencyScore = computeConsistencyScore(matched);
  const sizingIntelligence = computeSizingIntelligence(matched);

  const winRatePct = winRate * 100;
  const alphaScore =
    winRatePct * 0.35 +
    earlyEntryScore * 0.25 +
    consistencyScore * 0.2 +
    sizingIntelligence * 0.1 +
    exitQuality * 0.1;

  const riskTier: 'low' | 'medium' | 'high' =
    alphaScore > 70 ? 'low' : alphaScore > 40 ? 'medium' : 'high';

  return {
    walletAddress,
    winRate,
    avgPnlSol,
    tradeCount,
    avgPositionSizeSol,
    lastActiveAt,
    riskTier,
    earlyEntryScore,
    consistencyScore,
    sizingIntelligence,
    exitQuality,
    alphaScore,
  };
}

export async function saveWalletScore(score: WalletScoreResult): Promise<void> {
  await db
    .insert(walletScores)
    .values({
      walletAddress: score.walletAddress,
      winRate: score.winRate.toFixed(4),
      avgPnlSol: score.avgPnlSol.toFixed(9),
      tradeCount: score.tradeCount,
      avgPositionSizeSol: score.avgPositionSizeSol.toFixed(9),
      lastActiveAt: score.lastActiveAt ?? undefined,
      riskTier: score.riskTier,
      earlyEntryScore: score.earlyEntryScore.toFixed(2),
      consistencyScore: score.consistencyScore.toFixed(2),
      sizingIntelligence: score.sizingIntelligence.toFixed(2),
      exitQuality: score.exitQuality.toFixed(2),
      alphaScore: score.alphaScore.toFixed(2),
      computedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: walletScores.walletAddress,
      set: {
        winRate: score.winRate.toFixed(4),
        avgPnlSol: score.avgPnlSol.toFixed(9),
        tradeCount: score.tradeCount,
        avgPositionSizeSol: score.avgPositionSizeSol.toFixed(9),
        lastActiveAt: score.lastActiveAt ?? undefined,
        riskTier: score.riskTier,
        earlyEntryScore: score.earlyEntryScore.toFixed(2),
        consistencyScore: score.consistencyScore.toFixed(2),
        sizingIntelligence: score.sizingIntelligence.toFixed(2),
        exitQuality: score.exitQuality.toFixed(2),
        alphaScore: score.alphaScore.toFixed(2),
        computedAt: new Date(),
      },
    });
}

export async function computeAndSaveAllWalletScores(): Promise<number> {
  const wallets = await db.select({ address: walletWatchlist.address }).from(walletWatchlist);
  let updated = 0;
  for (const wallet of wallets) {
    const score = await computeWalletScore(wallet.address);
    await saveWalletScore(score);
    updated++;
  }
  return updated;
}
