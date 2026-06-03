import Redis from 'ioredis';
import { db } from '../db';
import { agentDecisions, openPositions, paperTrades } from '../db/schema';
import { eq } from 'drizzle-orm';
import { redis } from '../lib/redis';
import { scoreToken } from '../lib/scoring/tokenScorer';
import { analyzeVolume } from '../lib/scoring/volumeAnalyzer';
import { processEvent, startScoutSubscriber, SCOUT_CHANNEL } from './scoutAgent';
import { analyzeCandidate } from './analystAgent';
import { determineStrategy } from './strategyAgent';
import { assessRisk } from './riskAgent';
import type { RawWalletEvent, ScoutCandidate, FinalDecision } from './types';

const DECISIONS_CHANNEL = 'decisions:live';

async function persistDecision(
  decision: FinalDecision,
  candidate: ScoutCandidate,
): Promise<number | undefined> {
  try {
    const rows = await db
      .insert(agentDecisions)
      .values({
        triggerEventId: candidate.eventId,
        walletAddress: candidate.walletAddress,
        tokenMint: candidate.tokenMint,
        action: decision.action,
        sizeSol: decision.finalSizeSol.toFixed(9),
        // confidence stored as 0-1 fraction to match existing schema precision(5,4)
        confidence: (decision.confidence / 100).toFixed(4),
        reasoningJson: {
          reasoning: decision.reasoning,
          ignoreReason: decision.ignoreReason,
          riskReason: decision.riskReason,
        },
        inputTokens: decision.totalInputTokens,
        outputTokens: decision.totalOutputTokens,
        approved: decision.approved,
      })
      .returning({ id: agentDecisions.id });
    return rows[0]?.id;
  } catch (err) {
    console.error('[orchestrator] DB persist error:', err);
    return undefined;
  }
}

async function trackPosition(decision: FinalDecision, dbId: number | undefined): Promise<void> {
  if (!decision.approved || decision.action !== 'BUY') return;
  try {
    await db.insert(openPositions).values({
      walletAddress: decision.walletAddress,
      tokenMint: decision.tokenMint,
      entryEventId: decision.eventId,
      entryDecisionId: dbId,
      entrySizeSol: decision.finalSizeSol.toFixed(9),
    });
    await db.insert(paperTrades).values({
      decisionId: dbId,
      walletAddress: decision.walletAddress,
      tokenMint: decision.tokenMint,
      action: 'buy',
      sizeSol: decision.finalSizeSol.toFixed(9),
    });
  } catch (err) {
    console.error('[orchestrator] position tracking error:', err);
  }
}

function earlyIgnore(
  reason: string,
  candidate: ScoutCandidate,
): FinalDecision {
  return {
    action: 'IGNORE',
    finalSizeSol: 0,
    confidence: 0,
    reasoning: [],
    ignoreReason: reason,
    riskReason: 'pre_flight_check',
    approved: false,
    claudeCalled: false,
    totalInputTokens: 0,
    totalOutputTokens: 0,
    walletAddress: candidate.walletAddress,
    tokenMint: candidate.tokenMint,
    eventId: candidate.eventId,
  };
}

export async function runPipeline(
  candidate: ScoutCandidate,
): Promise<FinalDecision> {
  try {
    // ── Fetch scoring data before any AI call ──────────────────────────────
    const [tokenScore, volumeAnalysis] = await Promise.all([
      scoreToken(candidate.tokenMint),
      analyzeVolume(candidate.tokenMint),
    ]);

    // ── Hard rules: deterministic gates that save Claude API calls ─────────
    if (candidate.alphaScore < 35)
      return earlyIgnore('low_alpha_wallet', candidate);

    if (tokenScore.safetyScore < 40)
      return earlyIgnore('low_safety_score', candidate);

    if (!tokenScore.mintAuthorityRevoked)
      return earlyIgnore('mint_authority_active', candidate);

    if (tokenScore.liquidityScore < 20)
      return earlyIgnore('low_liquidity', candidate);

    // ── All gates passed — run the AI pipeline ─────────────────────────────
    const analystResult = await analyzeCandidate(candidate, tokenScore, volumeAnalysis);
    const strategyDecision = await determineStrategy(analystResult);
    const riskAssessment = await assessRisk(strategyDecision);

    const decision: FinalDecision = {
      action: strategyDecision.action,
      finalSizeSol: riskAssessment.finalSizeSol,
      confidence: strategyDecision.confidence,
      reasoning: strategyDecision.reasoning,
      ignoreReason: strategyDecision.ignoreReason,
      riskReason: riskAssessment.reason,
      approved: riskAssessment.approved,
      claudeCalled: true,
      totalInputTokens:
        analystResult.analystInputTokens + strategyDecision.strategyInputTokens,
      totalOutputTokens:
        analystResult.analystOutputTokens + strategyDecision.strategyOutputTokens,
      walletAddress: candidate.walletAddress,
      tokenMint: candidate.tokenMint,
      eventId: candidate.eventId,
    };

    const dbId = await persistDecision(decision, candidate);
    decision.dbId = dbId;

    await trackPosition(decision, dbId);

    if (decision.approved) {
      await redis
        .publish(DECISIONS_CHANNEL, JSON.stringify({ ...decision, dbId }))
        .catch(() => {});
    }

    console.log(
      `[orchestrator] decision=${decision.action} approved=${decision.approved} ` +
        `claudeCalled=${decision.claudeCalled} confidence=${decision.confidence} ` +
        `tokens=${decision.totalInputTokens}in+${decision.totalOutputTokens}out ` +
        `wallet=${candidate.walletAddress.slice(0, 8)}… token=${candidate.tokenMint.slice(0, 8)}…`,
    );

    return decision;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[orchestrator] pipeline error:', message);
    return {
      action: 'IGNORE',
      finalSizeSol: 0,
      confidence: 0,
      reasoning: [],
      ignoreReason: 'pipeline_error',
      riskReason: 'error',
      approved: false,
      claudeCalled: false,
      totalInputTokens: 0,
      totalOutputTokens: 0,
      walletAddress: candidate.walletAddress,
      tokenMint: candidate.tokenMint,
      eventId: candidate.eventId,
      error: message,
    };
  }
}

export async function runPipelineFromEvent(
  event: RawWalletEvent,
): Promise<FinalDecision | null> {
  const candidate = await processEvent(event);
  if (!candidate) return null;
  return runPipeline(candidate);
}

export function startOrchestrator(): void {
  // Subscribe to scout:candidates channel
  const subscriber = redis.duplicate() as Redis;

  subscriber.subscribe(SCOUT_CHANNEL, (err) => {
    if (err) console.error('[orchestrator] subscribe error:', err.message);
    else console.log('[orchestrator] subscribed to scout:candidates');
  });

  subscriber.on('message', async (_channel: string, message: string) => {
    try {
      const candidate = JSON.parse(message) as ScoutCandidate;
      candidate.timestamp = new Date(candidate.timestamp);
      await runPipeline(candidate);
    } catch (err) {
      console.error('[orchestrator] pipeline error:', err);
    }
  });

  subscriber.on('error', (err: Error) => {
    if ((err as NodeJS.ErrnoException).code !== 'ECONNREFUSED') {
      console.error('[orchestrator] redis error:', err.message);
    }
  });

  // Also start the scout which feeds this channel
  startScoutSubscriber(() => {});

  console.log('[orchestrator] started — Scout → Analyst → Strategy → Risk pipeline live');
}
