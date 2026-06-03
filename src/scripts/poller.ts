/**
 * Standalone poller process.
 * Run with: npm run poller
 */
import 'dotenv/config';
import { pollWallets } from '../lib/poller';
import { redis } from '../lib/redis';
import { pgClient } from '../db';

const INTERVAL_MS = 8_000;

let running = false;

async function tick() {
  if (running) return; // skip if previous poll is still in flight
  running = true;
  try {
    await pollWallets();
  } catch (err) {
    console.error('[poller] unhandled error:', err);
  } finally {
    running = false;
  }
}

async function main() {
  console.log('[poller] starting…');
  console.log(`[poller] RPC  : ${process.env.SOLANA_RPC_URL ?? 'https://api.devnet.solana.com'}`);
  console.log(`[poller] interval : ${INTERVAL_MS}ms`);
  console.log('[poller] press Ctrl+C to stop\n');

  // First poll immediately
  await tick();

  const timer = setInterval(tick, INTERVAL_MS);

  // Graceful shutdown
  const shutdown = async () => {
    console.log('\n[poller] shutting down…');
    clearInterval(timer);
    await redis.quit().catch(() => {});
    await pgClient.end().catch(() => {});
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[poller] fatal:', err);
  process.exit(1);
});
