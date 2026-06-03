import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { walletWatchlist } from '@/db/schema';

export async function POST(req: NextRequest) {
  let body: { address?: string; label?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const { address, label } = body;
  if (!address || address.length < 32) {
    return NextResponse.json({ error: 'Invalid wallet address' }, { status: 400 });
  }
  if (!label || label.trim().length === 0) {
    return NextResponse.json({ error: 'Label is required' }, { status: 400 });
  }

  try {
    const rows = await db
      .insert(walletWatchlist)
      .values({ address: address.trim(), label: label.trim() })
      .onConflictDoNothing()
      .returning();

    if (rows.length === 0) {
      return NextResponse.json({ error: 'Wallet already exists' }, { status: 409 });
    }

    return NextResponse.json(rows[0], { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
