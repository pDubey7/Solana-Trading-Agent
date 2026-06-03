import 'dotenv/config';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { db, pgClient } from '../db';

async function main() {
  console.log('Running migrations…');
  await migrate(db, { migrationsFolder: './drizzle' });
  console.log('Migrations complete.');
  await pgClient.end();
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
