import { NextResponse } from 'next/server';
import { db } from '../../../../db';
import { agentDecisions } from '../../../../db/schema';
import { gte, sql } from 'drizzle-orm';
import { redis } from '../../../../lib/redis';
import { getDailyKey } from '../../../../lib/aiClient';

// Haiku 4.5 pricing: $1.00/MTok input, $5.00/MTok output
const INPUT_COST_PER_TOKEN = 1 / 1_000_000;
const OUTPUT_COST_PER_TOKEN = 5 / 1_000_000;

export async function GET() {
  try {
    const todayUtcMidnight = new Date();
    todayUtcMidnight.setUTCHours(0, 0, 0, 0);

    const [statsRows, callsRaw] = await Promise.all([
      db
        .select({
          decisionsToday: sql<string>`count(*)`,
          inputTokens: sql<string>`coalesce(sum(input_tokens), 0)`,
          outputTokens: sql<string>`coalesce(sum(output_tokens), 0)`,
          approvedToday: sql<string>`count(*) filter (where approved = true)`,
        })
        .from(agentDecisions)
        .where(gte(agentDecisions.createdAt, todayUtcMidnight)),
      redis.get(getDailyKey()).catch(() => '0'),
    ]);

    const stats = statsRows[0] ?? { decisionsToday: '0', inputTokens: '0', outputTokens: '0', approvedToday: '0' };
    const inputTokens = parseInt(stats.inputTokens, 10);
    const outputTokens = parseInt(stats.outputTokens, 10);
    const estimatedCostUsd =
      inputTokens * INPUT_COST_PER_TOKEN + outputTokens * OUTPUT_COST_PER_TOKEN;

    return NextResponse.json({
      callsToday: parseInt(callsRaw ?? '0', 10),
      dailyLimit: 200,
      decisionsToday: parseInt(stats.decisionsToday, 10),
      approvedToday: parseInt(stats.approvedToday, 10),
      inputTokens,
      outputTokens,
      estimatedCostUsd: parseFloat(estimatedCostUsd.toFixed(6)),
      model: 'claude-haiku-4-5',
    });
  } catch (err) {
    console.error('[/api/agent/stats]', err);
    return NextResponse.json({ error: 'Stats query failed' }, { status: 500 });
  }
}
