import { db } from '../db';
import { openPositions } from '../db/schema';
import { eq, and } from 'drizzle-orm';
import { callClaude, parseJsonResponse } from '../lib/aiClient';
import type { AnalystResult, StrategyDecision, AgentAction } from './types';

const STRATEGY_SYSTEM_PROMPT = `You are a crypto trading strategy agent for a Solana DEX paper-trading system. \
All trades are paper (simulated) — no real funds are at risk.

Given analyst findings, decide the optimal action and respond ONLY with valid JSON — no markdown:
{"action": "BUY"|"SELL"|"IGNORE"|"REDUCE"|"INCREASE", "confidence": <integer 0-100>, "reasoning": <string[2-4]>}`;

interface StrategyJsonResponse {
  action: AgentAction;
  confidence: number;
  reasoning: string[];
}

function ignore(reason: string): StrategyDecision {
  return {
    analystResult: null as unknown as AnalystResult, // filled in by caller
    action: 'IGNORE',
    confidence: 0,
    reasoning: [],
    ignoreReason: reason,
    strategyInputTokens: 0,
    strategyOutputTokens: 0,
  };
}

export async function determineStrategy(
  analystResult: AnalystResult,
  options?: { skipAI?: boolean; simulatedOpenPositions?: number },
): Promise<StrategyDecision> {
  const { candidate, tokenScore, volumeAnalysis } = analystResult;

  // ── Remaining hard rules (safetyScore / mintAuthority / liquidity / alpha
  //    are enforced earlier in the orchestrator before any Claude call) ────
  if (tokenScore.creatorRugHistory === 'HARD_BLOCK')
    return { ...ignore('rug_history'), analystResult };

  // Check open positions count — use simulated count in backtest mode
  let openCount: number;
  if (options?.simulatedOpenPositions !== undefined) {
    openCount = options.simulatedOpenPositions;
  } else {
    const openRows = await db
      .select({ id: openPositions.id })
      .from(openPositions)
      .where(and(eq(openPositions.isOpen, true)));
    openCount = openRows.length;
  }

  if (openCount >= 3)
    return { ...ignore('max_positions_reached'), analystResult };

  // ── Confidence reducers — computed before AI call ──────────────────────
  let confidenceAdjustment = 0;
  if ((candidate.tradeCount ?? 0) < 10) confidenceAdjustment -= 20;
  if (tokenScore.tokenAge < 1) confidenceAdjustment -= 25;
  if (Math.abs(volumeAnalysis.volumeChange24hPct) > 400) confidenceAdjustment -= 15;

  // ── skipAI: deterministic decision for backtest mode ───────────────────
  if (options?.skipAI) {
    const combined = candidate.alphaScore + (tokenScore.safetyScore ?? 0);
    if (combined >= 100 && candidate.alphaScore >= 35) {
      const confidence = Math.max(0, Math.min(100, Math.floor(combined / 2) + confidenceAdjustment));
      return {
        analystResult,
        action: 'BUY',
        confidence,
        reasoning: ['deterministic_backtest'],
        strategyInputTokens: 0,
        strategyOutputTokens: 0,
      };
    }
    return { ...ignore('low_combined_score'), analystResult };
  }

  // ── Claude strategy call ───────────────────────────────────────────────
  const context = JSON.stringify({
    walletAlphaScore: candidate.alphaScore,
    walletWinRate: candidate.walletWinRate,
    walletTradeCount: candidate.tradeCount,
    tokenSafetyScore: tokenScore.safetyScore,
    tokenLiquidityScore: tokenScore.liquidityScore,
    tokenAge: tokenScore.tokenAge,
    holderConcentrationRisk: tokenScore.holderConcentrationRisk,
    volumeTrend: volumeAnalysis.volumeTrend,
    volumeChange24hPct: volumeAnalysis.volumeChange24hPct,
    analystRiskScore: analystResult.riskScore,
    analystSummary: analystResult.summary,
    analystFlags: analystResult.flags,
    confidenceAdjustment,
    openPositions: openCount,
    amountSol: candidate.amountSol,
  });

  const result = await callClaude(
    STRATEGY_SYSTEM_PROMPT,
    `Determine trading strategy for this opportunity:\n${context}`,
    256,
  );

  if (!result) {
    return {
      analystResult,
      action: 'IGNORE',
      confidence: 0,
      reasoning: [],
      ignoreReason: 'daily_limit_reached',
      strategyInputTokens: 0,
      strategyOutputTokens: 0,
    };
  }

  let parsed: StrategyJsonResponse;
  try {
    parsed = parseJsonResponse<StrategyJsonResponse>(result.text);
  } catch {
    parsed = { action: 'IGNORE', confidence: 0, reasoning: ['parse_error'] };
  }

  // Apply confidence reducers to Claude's output
  const finalConfidence = Math.max(
    0,
    Math.min(100, (parsed.confidence ?? 50) + confidenceAdjustment),
  );

  return {
    analystResult,
    action: (parsed.action as AgentAction) ?? 'IGNORE',
    confidence: finalConfidence,
    reasoning: Array.isArray(parsed.reasoning) ? parsed.reasoning : [],
    strategyInputTokens: result.inputTokens,
    strategyOutputTokens: result.outputTokens,
  };
}
