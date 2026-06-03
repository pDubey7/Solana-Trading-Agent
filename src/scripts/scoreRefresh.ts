import 'dotenv/config';
import cron from 'node-cron';
import { computeAndSaveAllWalletScores } from '../lib/scoring/walletScorer';
import { pgClient } from '../db';

async function refresh() {
  const start = Date.now();
  console.log(`[score-refresh] ${new Date().toISOString()} — starting`);
  try {
    const updated = await computeAndSaveAllWalletScores();
    console.log(`[score-refresh] updated ${updated} wallet(s) in ${Date.now() - start}ms`);
  } catch (err) {
    console.error('[score-refresh] error:', err);
  }
}

// Run immediately on start, then every 15 minutes
refresh();

cron.schedule('*/15 * * * *', () => {
  refresh().catch((err) => console.error('[score-refresh] cron error:', err));
});

console.log('[score-refresh] scheduler running — every 15 minutes');

process.on('SIGINT', async () => {
  console.log('[score-refresh] shutting down');
  await pgClient.end().catch(() => {});
  process.exit(0);
});

process.on('SIGTERM', async () => {
  console.log('[score-refresh] shutting down');
  await pgClient.end().catch(() => {});
  process.exit(0);
});
