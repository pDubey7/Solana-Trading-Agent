import { NextResponse } from 'next/server';
import { sql } from 'drizzle-orm';
import { db } from '@/db';
import { redis } from '@/lib/redis';

const POLLER_HEARTBEAT_KEY = 'poller:heartbeat';
const STALE_THRESHOLD_MS = 60_000; // poller missed >1 full cycle

export async function GET() {
  const result: Record<string, string> = {
    network: 'devnet',
  };

  // DB check
  try {
    await db.execute(sql`SELECT 1`);
    result.db = 'ok';
  } catch (err) {
    result.db = `error: ${err instanceof Error ? err.message : String(err)}`;
  }

  // Redis check
  try {
    const pong = await redis.ping();
    result.redis = pong === 'PONG' ? 'ok' : `unexpected: ${pong}`;
  } catch (err) {
    result.redis = `error: ${err instanceof Error ? err.message : String(err)}`;
  }

  // Poller heartbeat check (written every poll cycle)
  try {
    const ts = await redis.get(POLLER_HEARTBEAT_KEY);
    if (!ts) {
      result.poller = 'not_running';
    } else {
      const age = Date.now() - parseInt(ts, 10);
      result.poller = age < STALE_THRESHOLD_MS ? 'ok' : 'stale';
    }
  } catch {
    result.poller = 'error';
  }

  const status =
    result.db === 'ok' && result.redis === 'ok' ? 200 : 503;

  return NextResponse.json(result, { status });
}
