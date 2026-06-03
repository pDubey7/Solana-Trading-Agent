import 'dotenv/config';
import Redis from 'ioredis';
import { startOrchestrator } from '../agents/orchestrator';
import { execute } from '../lib/execution/executionEngine';
import { pgClient } from '../db';
import { redis } from '../lib/redis';
import type { FinalDecision } from '../agents/types';

startOrchestrator();

// Subscribe to approved decisions and execute them
const execSubscriber = redis.duplicate() as Redis;

execSubscriber.subscribe('decisions:live', (err) => {
  if (err) console.error('[exec-subscriber] subscribe error:', err.message);
  else console.log('[exec-subscriber] listening on decisions:live');
});

execSubscriber.on('message', async (_channel: string, message: string) => {
  try {
    const decision = JSON.parse(message) as FinalDecision & { dbId?: number };
    if (!decision.approved) return;
    if (decision.action !== 'BUY' && decision.action !== 'SELL') return;

    await execute({
      decisionId: decision.dbId,
      action: decision.action,
      tokenMint: decision.tokenMint,
      sizeSol: decision.finalSizeSol,
      walletAddress: decision.walletAddress,
    });
  } catch (err) {
    console.error('[exec-subscriber] error:', err);
  }
});

execSubscriber.on('error', (err: Error) => {
  if ((err as NodeJS.ErrnoException).code !== 'ECONNREFUSED') {
    console.error('[exec-subscriber] redis error:', err.message);
  }
});

process.on('SIGINT', async () => {
  console.log('[orchestrator-runner] shutting down');
  await pgClient.end().catch(() => {});
  process.exit(0);
});

process.on('SIGTERM', async () => {
  console.log('[orchestrator-runner] shutting down');
  await pgClient.end().catch(() => {});
  process.exit(0);
});
