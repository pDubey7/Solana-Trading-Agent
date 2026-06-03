import { NextRequest, NextResponse } from 'next/server';
import { db } from '../../../../../db';
import { openPositions } from '../../../../../db/schema';
import { eq } from 'drizzle-orm';
import { execute } from '../../../../../lib/execution/executionEngine';

export async function POST(
  _req: NextRequest,
  { params }: { params: { id: string } },
) {
  const positionId = parseInt(params.id, 10);
  if (isNaN(positionId)) {
    return NextResponse.json({ error: 'Invalid position id' }, { status: 400 });
  }

  const rows = await db
    .select()
    .from(openPositions)
    .where(eq(openPositions.id, positionId))
    .limit(1);

  if (!rows[0]) {
    return NextResponse.json({ error: 'Position not found' }, { status: 404 });
  }
  if (!rows[0].isOpen) {
    return NextResponse.json({ error: 'Position already closed' }, { status: 409 });
  }

  const pos = rows[0];

  try {
    const result = await execute({
      action: 'SELL',
      tokenMint: pos.tokenMint,
      sizeSol: parseFloat(pos.entrySizeSol),
      walletAddress: pos.walletAddress,
      positionId,
    });

    if (!result.success) {
      return NextResponse.json({ error: result.error }, { status: 422 });
    }

    return NextResponse.json({ positionId, ...result });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
