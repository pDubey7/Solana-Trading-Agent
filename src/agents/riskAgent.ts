import { db } from '../db';
import { openPositions, paperTrades } from '../db/schema';
import { eq, and, gte, isNotNull, sql } from 'drizzle-orm';
import type { StrategyDecision, RiskAssessment } from './types';

const MAX_POSITION_SIZE_SOL = 0.5;
const MAX_OPEN_POSITIONS = 3;
const DAILY_LOSS_LIMIT_SOL = 1.0;

export async function assessRisk(
  decision: StrategyDecision,
  options?: { openPositionCount?: number; todayPnlSol?: number },
): Promise<RiskAssessment> {
  // Ignored decisions are always approved with size 0
  if (decision.action === 'IGNORE') {
    return { approved: false, finalSizeSol: 0, reason: decision.ignoreReason ?? 'ignored' };
  }

  // Check open positions cap — use provided count in backtest mode to skip DB
  let openCount: number;
  if (options?.openPositionCount !== undefined) {
    openCount = options.openPositionCount;
  } else {
    const openRows = await db
      .select({ id: openPositions.id })
      .from(openPositions)
      .where(eq(openPositions.isOpen, true));
    openCount = openRows.length;
  }

  if (openCount >= MAX_OPEN_POSITIONS) {
    return { approved: false, finalSizeSol: 0, reason: 'max_positions_reached' };
  }

  // Check daily loss limit — use provided value in backtest mode to skip DB
  let totalPnlToday: number;
  if (options?.todayPnlSol !== undefined) {
    totalPnlToday = options.todayPnlSol;
  } else {
    const todayUtcMidnight = new Date();
    todayUtcMidnight.setUTCHours(0, 0, 0, 0);

    const lossRows = await db
      .select({ totalPnl: sql<string>`coalesce(sum(pnl_sol), 0)` })
      .from(paperTrades)
      .where(
        and(
          gte(paperTrades.closedAt, todayUtcMidnight),
          isNotNull(paperTrades.pnlSol),
        ),
      );
    totalPnlToday = parseFloat(lossRows[0]?.totalPnl ?? '0');
  }

  if (totalPnlToday <= -DAILY_LOSS_LIMIT_SOL) {
    return { approved: false, finalSizeSol: 0, reason: 'daily_loss_limit_reached' };
  }

  // Cap position size
  const candidate = decision.analystResult.candidate;
  const requestedSize = Math.min(candidate.amountSol, MAX_POSITION_SIZE_SOL);

  return {
    approved: true,
    finalSizeSol: requestedSize,
    reason: 'risk_checks_passed',
  };
}
