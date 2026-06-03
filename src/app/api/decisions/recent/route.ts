import { NextResponse } from 'next/server';
import { db } from '../../../../db';
import { agentDecisions } from '../../../../db/schema';
import { desc, isNotNull } from 'drizzle-orm';

export async function GET() {
  try {
    const rows = await db
      .select()
      .from(agentDecisions)
      .where(isNotNull(agentDecisions.walletAddress))
      .orderBy(desc(agentDecisions.createdAt))
      .limit(50);

    return NextResponse.json(rows);
  } catch (err) {
    console.error('[/api/decisions/recent]', err);
    return NextResponse.json({ error: 'Query failed' }, { status: 500 });
  }
}
