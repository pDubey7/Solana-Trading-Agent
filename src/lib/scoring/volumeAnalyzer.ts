import { db } from '../../db';
import { walletEvents } from '../../db/schema';
import { eq, and, gte, count } from 'drizzle-orm';

export interface VolumeAnalysis {
  tokenMint: string;
  count1h: number;
  count24h: number;
  volumeTrend: 'up' | 'flat' | 'down';
  volumeChange24hPct: number;
}

export async function analyzeVolume(tokenMint: string): Promise<VolumeAnalysis> {
  const now = new Date();
  const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);
  const twentyFourHoursAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);

  const [row1h, row24h] = await Promise.all([
    db
      .select({ total: count() })
      .from(walletEvents)
      .where(and(eq(walletEvents.tokenMint, tokenMint), gte(walletEvents.timestamp, oneHourAgo))),
    db
      .select({ total: count() })
      .from(walletEvents)
      .where(
        and(eq(walletEvents.tokenMint, tokenMint), gte(walletEvents.timestamp, twentyFourHoursAgo)),
      ),
  ]);

  const count1h = Number(row1h[0]?.total ?? 0);
  const count24h = Number(row24h[0]?.total ?? 0);

  // Extrapolate 1h rate to 24h and compare against actual 24h volume
  const projected24h = count1h * 24;
  const base = Math.max(1, count24h);
  const volumeChange24hPct = ((projected24h - count24h) / base) * 100;

  let volumeTrend: 'up' | 'flat' | 'down';
  if (volumeChange24hPct > 20) {
    volumeTrend = 'up';
  } else if (volumeChange24hPct < -20) {
    volumeTrend = 'down';
  } else {
    volumeTrend = 'flat';
  }

  return { tokenMint, count1h, count24h, volumeTrend, volumeChange24hPct };
}
