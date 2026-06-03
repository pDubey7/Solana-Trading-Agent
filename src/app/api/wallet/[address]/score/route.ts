import { NextRequest, NextResponse } from 'next/server';
import { db } from '../../../../../db';
import { walletScores } from '../../../../../db/schema';
import { eq } from 'drizzle-orm';
import { computeWalletScore, saveWalletScore } from '../../../../../lib/scoring/walletScorer';

export async function GET(
  _req: NextRequest,
  { params }: { params: { address: string } },
) {
  const { address } = params;

  if (!address || address.length < 32) {
    return NextResponse.json({ error: 'Invalid wallet address' }, { status: 400 });
  }

  try {
    // Return cached score if computed in last 15 minutes
    const cached = await db
      .select()
      .from(walletScores)
      .where(eq(walletScores.walletAddress, address))
      .limit(1);

    const fifteenMinAgo = new Date(Date.now() - 15 * 60 * 1000);
    if (cached.length > 0 && cached[0].computedAt > fifteenMinAgo) {
      return NextResponse.json(cached[0]);
    }

    // Compute fresh score
    const score = await computeWalletScore(address);
    await saveWalletScore(score);
    return NextResponse.json(score);
  } catch (err) {
    console.error('[wallet-score]', err);
    return NextResponse.json({ error: 'Failed to compute score' }, { status: 500 });
  }
}
