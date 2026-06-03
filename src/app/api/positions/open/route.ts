import { NextResponse } from 'next/server';
import { db } from '../../../../db';
import { openPositions } from '../../../../db/schema';
import { eq } from 'drizzle-orm';

export async function GET() {
  try {
    const rows = await db
      .select()
      .from(openPositions)
      .where(eq(openPositions.isOpen, true))
      .orderBy(openPositions.enteredAt);

    return NextResponse.json(rows);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
