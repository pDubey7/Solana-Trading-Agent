import { callClaude, parseJsonResponse } from '../lib/aiClient';
import type { TokenScore } from '../lib/scoring/tokenScorer';
import type { VolumeAnalysis } from '../lib/scoring/volumeAnalyzer';
import type { ScoutCandidate, AnalystResult } from './types';

const ANALYST_SYSTEM_PROMPT = `You are a crypto trade analyst for a Solana DEX paper-trading agent running on Devnet. \
Assess trade opportunities based on wallet performance metrics and token safety data.

Respond ONLY with valid JSON — no markdown, no explanations outside the JSON:
{"riskScore": <integer 1-10, 1=very safe 10=very risky>, "summary": <string 1-2 sentences>, "flags": <string[]>}`;

interface AnalystJsonResponse {
  riskScore: number;
  summary: string;
  flags: string[];
}

export async function analyzeCandidate(
  candidate: ScoutCandidate,
  tokenScore: TokenScore,
  volumeAnalysis: VolumeAnalysis,
): Promise<AnalystResult> {
  const context = JSON.stringify({
    walletWinRate: candidate.walletWinRate,
    alphaScore: candidate.alphaScore,
    tradeCount: candidate.tradeCount,
    avgPnlSol: candidate.avgPnlSol,
    riskTier: candidate.riskTier,
    tokenAge: tokenScore.tokenAge,
    liquidityScore: tokenScore.liquidityScore,
    holderConcentrationRisk: tokenScore.holderConcentrationRisk,
    safetyScore: tokenScore.safetyScore,
    safetyStatus: tokenScore.safetyStatus,
    mintAuthorityRevoked: tokenScore.mintAuthorityRevoked,
    freezeAuthorityActive: tokenScore.freezeAuthorityActive,
    creatorRugHistory: tokenScore.creatorRugHistory,
    volumeTrend: volumeAnalysis.volumeTrend,
    volumeChange24hPct: volumeAnalysis.volumeChange24hPct,
    amountSol: candidate.amountSol,
  });

  const result = await callClaude(
    ANALYST_SYSTEM_PROMPT,
    `Analyze this trade opportunity:\n${context}`,
    256,
  );

  if (!result) {
    return {
      candidate,
      tokenScore,
      volumeAnalysis,
      riskScore: 5,
      summary: 'Analysis skipped — daily AI call limit reached.',
      flags: ['daily_limit_reached'],
      analystInputTokens: 0,
      analystOutputTokens: 0,
    };
  }

  let parsed: AnalystJsonResponse;
  try {
    parsed = parseJsonResponse<AnalystJsonResponse>(result.text);
  } catch {
    parsed = { riskScore: 5, summary: result.text.slice(0, 200), flags: ['parse_error'] };
  }

  return {
    candidate,
    tokenScore,
    volumeAnalysis,
    riskScore: Math.max(1, Math.min(10, parsed.riskScore ?? 5)),
    summary: parsed.summary ?? '',
    flags: Array.isArray(parsed.flags) ? parsed.flags : [],
    analystInputTokens: result.inputTokens,
    analystOutputTokens: result.outputTokens,
  };
}
