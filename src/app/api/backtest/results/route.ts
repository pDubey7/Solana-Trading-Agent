import { NextResponse } from 'next/server';
import { db } from '../../../../db';
import { backtestResults } from '../../../../db/schema';
import { desc } from 'drizzle-orm';

export async function GET() {
  try {
    const rows = await db
      .select()
      .from(backtestResults)
      .orderBy(desc(backtestResults.createdAt))
      .limit(10);

    return NextResponse.json(rows);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
