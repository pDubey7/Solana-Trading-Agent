import Redis from 'ioredis';
import { db } from '../db';
import { walletEvents, walletScores } from '../db/schema';
import { eq } from 'drizzle-orm';
import { redis } from '../lib/redis';
import type { RawWalletEvent, ScoutCandidate } from './types';

const ALPHA_THRESHOLD = 30;
export const SCOUT_CHANNEL = 'scout:candidates';

export async function processEvent(
  event: RawWalletEvent,
): Promise<ScoutCandidate | null> {
  // Only forward buy events
  if (event.action !== 'buy') return null;
  if (!event.tokenMint) return null;

  // Look up wallet score
  const scoreRows = await db
    .select()
    .from(walletScores)
    .where(eq(walletScores.walletAddress, event.walletAddress))
    .limit(1);

  const score = scoreRows[0];
  const alphaScore = score ? parseFloat(score.alphaScore ?? '0') : 0;

  // Filter: alpha score must exceed threshold
  // (wallets with no score yet get alpha 0 — they won't pass; seed scores first)
  if (alphaScore <= ALPHA_THRESHOLD) return null;

  // Look up the DB event ID by signature
  const dbEventRows = await db
    .select({ id: walletEvents.id })
    .from(walletEvents)
    .where(eq(walletEvents.signature, event.signature))
    .limit(1);

  const eventId = dbEventRows[0]?.id;
  if (!eventId) return null;

  return {
    eventId,
    walletAddress: event.walletAddress,
    tokenMint: event.tokenMint,
    amountSol: parseFloat(event.amountSol),
    timestamp: new Date(event.timestamp),
    alphaScore,
    walletWinRate: score ? parseFloat(score.winRate ?? '0') : 0,
    tradeCount: score?.tradeCount ?? 0,
    riskTier: score?.riskTier ?? 'high',
    avgPnlSol: score ? parseFloat(score.avgPnlSol ?? '0') : 0,
  };
}

export function startScoutSubscriber(
  onCandidate: (candidate: ScoutCandidate) => void,
): void {
  // ioredis requires a dedicated connection for pub/sub
  const subscriber = redis.duplicate() as Redis;

  subscriber.subscribe('wallet:events', (err) => {
    if (err) console.error('[scout] subscribe error:', err.message);
    else console.log('[scout] subscribed to wallet:events');
  });

  subscriber.on('message', async (_channel: string, message: string) => {
    try {
      const event = JSON.parse(message) as RawWalletEvent;
      const candidate = await processEvent(event);
      if (!candidate) return;

      console.log(
        `[scout] candidate: wallet=${candidate.walletAddress.slice(0, 8)}… ` +
          `token=${candidate.tokenMint.slice(0, 8)}… alpha=${candidate.alphaScore.toFixed(1)}`,
      );

      // Publish to scout:candidates channel
      await redis.publish(SCOUT_CHANNEL, JSON.stringify(candidate));
      onCandidate(candidate);
    } catch (err) {
      console.error('[scout] processing error:', err);
    }
  });

  subscriber.on('error', (err: Error) => {
    if ((err as NodeJS.ErrnoException).code !== 'ECONNREFUSED') {
      console.error('[scout] redis error:', err.message);
    }
  });
}
