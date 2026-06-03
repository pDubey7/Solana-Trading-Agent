import { NextResponse } from 'next/server';
import { db } from '@/db';
import { walletWatchlist } from '@/db/schema';
import { desc } from 'drizzle-orm';

export async function GET() {
  try {
    const rows = await db
      .select()
      .from(walletWatchlist)
      .orderBy(desc(walletWatchlist.addedAt));

    return NextResponse.json(rows);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
