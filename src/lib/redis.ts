import Redis from 'ioredis';

declare global {
  // eslint-disable-next-line no-var
  var redisClient: Redis | undefined;
}

function createRedisClient() {
  const url = process.env.REDIS_URL ?? 'redis://localhost:6379';
  const client = new Redis(url, {
    maxRetriesPerRequest: 3,
    lazyConnect: false,
  });

  client.on('error', (err) => {
    // Suppress ECONNREFUSED noise during startup; caller handles retry
    if ((err as NodeJS.ErrnoException).code !== 'ECONNREFUSED') {
      console.error('[redis] connection error:', err.message);
    }
  });

  return client;
}

export const redis = global.redisClient ?? createRedisClient();

if (process.env.NODE_ENV !== 'production') global.redisClient = redis;
