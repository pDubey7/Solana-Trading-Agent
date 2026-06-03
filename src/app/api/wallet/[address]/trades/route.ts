import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { paperTrades } from '@/db/schema';
import { eq, desc } from 'drizzle-orm';

export async function GET(
  _req: NextRequest,
  { params }: { params: { address: string } },
) {
  const { address } = params;
  if (!address) {
    return NextResponse.json({ error: 'Address required' }, { status: 400 });
  }

  try {
    const rows = await db
      .select()
      .from(paperTrades)
      .where(eq(paperTrades.walletAddress, address))
      .orderBy(desc(paperTrades.openedAt))
      .limit(100);

    return NextResponse.json(rows);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
