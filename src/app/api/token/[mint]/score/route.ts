import { NextRequest, NextResponse } from 'next/server';
import { scoreToken } from '../../../../../lib/scoring/tokenScorer';
import { analyzeVolume } from '../../../../../lib/scoring/volumeAnalyzer';

export async function GET(
  _req: NextRequest,
  { params }: { params: { mint: string } },
) {
  const { mint } = params;

  if (!mint || mint.length < 32) {
    return NextResponse.json({ error: 'Invalid mint address' }, { status: 400 });
  }

  try {
    const [tokenScore, volumeAnalysis] = await Promise.all([
      scoreToken(mint),
      analyzeVolume(mint),
    ]);

    return NextResponse.json({ ...tokenScore, volumeAnalysis });
  } catch (err) {
    console.error('[token-score]', err);
    return NextResponse.json({ error: 'Failed to compute score' }, { status: 500 });
  }
}
