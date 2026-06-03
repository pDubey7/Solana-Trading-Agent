import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

const connectionString =
  process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5432/trading';

// Use SSL for remote hosts (Supabase, Neon, etc.), skip for localhost.
const isLocal =
  connectionString.includes('localhost') || connectionString.includes('127.0.0.1');

declare global {
  // eslint-disable-next-line no-var
  var pgClient: ReturnType<typeof postgres> | undefined;
}

export const pgClient =
  global.pgClient ??
  postgres(connectionString, {
    ssl: isLocal ? false : { rejectUnauthorized: false },
    max: 10,
  });

if (process.env.NODE_ENV !== 'production') global.pgClient = pgClient;

export const db = drizzle(pgClient, { schema });
