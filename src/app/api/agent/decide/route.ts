import { NextRequest, NextResponse } from 'next/server';
import { db } from '../../../../db';
import { walletEvents, walletScores } from '../../../../db/schema';
import { eq } from 'drizzle-orm';
import { runPipeline } from '../../../../agents/orchestrator';
import { execute } from '../../../../lib/execution/executionEngine';
import type { ScoutCandidate } from '../../../../agents/types';

export async function POST(req: NextRequest) {
  let body: { walletAddress?: string; tokenMint?: string; eventId?: number };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const { walletAddress, tokenMint, eventId } = body;
  if (!walletAddress || !tokenMint || !eventId) {
    return NextResponse.json(
      { error: 'walletAddress, tokenMint, and eventId are required' },
      { status: 400 },
    );
  }

  try {
    // Fetch wallet score
    const scoreRows = await db
      .select()
      .from(walletScores)
      .where(eq(walletScores.walletAddress, walletAddress))
      .limit(1);
    const score = scoreRows[0];

    // Fetch the triggering event
    const eventRows = await db
      .select()
      .from(walletEvents)
      .where(eq(walletEvents.id, eventId))
      .limit(1);

    if (!eventRows[0]) {
      return NextResponse.json({ error: 'Event not found' }, { status: 404 });
    }

    const candidate: ScoutCandidate = {
      eventId,
      walletAddress,
      tokenMint,
      amountSol: parseFloat(eventRows[0].amountSol),
      timestamp: eventRows[0].timestamp,
      alphaScore: score ? parseFloat(score.alphaScore ?? '0') : 0,
      walletWinRate: score ? parseFloat(score.winRate ?? '0') : 0,
      tradeCount: score?.tradeCount ?? 0,
      riskTier: score?.riskTier ?? 'high',
      avgPnlSol: score ? parseFloat(score.avgPnlSol ?? '0') : 0,
    };

    const decision = await runPipeline(candidate);

    // runPipeline never throws — errors are captured in decision.error
    if (decision.error) {
      return NextResponse.json(decision, { status: 500 });
    }

    // Trigger execution engine for approved decisions
    let executionResult;
    if (decision.approved && (decision.action === 'BUY' || decision.action === 'SELL')) {
      executionResult = await execute({
        decisionId: decision.dbId,
        action: decision.action,
        tokenMint: decision.tokenMint,
        sizeSol: decision.finalSizeSol,
        walletAddress: decision.walletAddress,
      });
    }

    return NextResponse.json({ ...decision, execution: executionResult ?? null });
  } catch (err) {
    // Unexpected error before runPipeline (DB lookup, JSON parse, etc.)
    const message = err instanceof Error ? err.message : String(err);
    console.error('[/api/agent/decide] pre-pipeline error:', message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
