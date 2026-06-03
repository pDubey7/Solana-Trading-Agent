import { NextResponse } from 'next/server';
import { db } from '../../../../db';
import { walletScores } from '../../../../db/schema';
import { desc, isNotNull } from 'drizzle-orm';

export async function GET() {
  try {
    const rows = await db
      .select()
      .from(walletScores)
      .where(isNotNull(walletScores.alphaScore))
      .orderBy(desc(walletScores.alphaScore))
      .limit(20);

    return NextResponse.json(rows);
  } catch (err) {
    console.error('[leaderboard]', err);
    return NextResponse.json({ error: 'Failed to fetch leaderboard' }, { status: 500 });
  }
}
