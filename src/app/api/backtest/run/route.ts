import { NextRequest, NextResponse } from 'next/server';
import { runBacktest } from '../../../../lib/backtest/backtestRunner';

export async function POST(req: NextRequest) {
  let body: { walletAddress?: string; startDate?: string; endDate?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const { walletAddress, startDate, endDate } = body;
  if (!walletAddress || !startDate || !endDate) {
    return NextResponse.json(
      { error: 'walletAddress, startDate, and endDate are required' },
      { status: 400 },
    );
  }

  const start = new Date(startDate);
  const end = new Date(endDate);
  if (isNaN(start.getTime()) || isNaN(end.getTime())) {
    return NextResponse.json({ error: 'Invalid date format' }, { status: 400 });
  }
  if (start >= end) {
    return NextResponse.json({ error: 'startDate must be before endDate' }, { status: 400 });
  }

  try {
    const result = await runBacktest({ walletAddress, startDate: start, endDate: end });
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[/api/backtest/run]', message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
