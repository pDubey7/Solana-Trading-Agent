/**
 * Generates 3 fresh Devnet keypairs, airdrops 2 SOL each, and seeds
 * wallet_watchlist. Private keys are written to wallets.json (gitignored).
 */
import 'dotenv/config';
import { Keypair, LAMPORTS_PER_SOL } from '@solana/web3.js';
import * as fs from 'fs';
import * as path from 'path';
import { db, pgClient } from '../db';
import { walletWatchlist } from '../db/schema';
import { getConnection } from '../lib/solana';
import { redis } from '../lib/redis';
import { PAPER_BALANCE_KEY, INITIAL_BALANCE_SOL } from '../lib/execution/executionEngine';

const LABELS = ['whale-1', 'whale-2', 'whale-3'] as const;
const AIRDROP_SOL = 2;
const WALLETS_FILE = path.resolve(process.cwd(), 'wallets.json');

async function airdropWithRetry(
  connection: ReturnType<typeof getConnection>,
  keypair: Keypair,
  label: string,
): Promise<void> {
  const MAX_RETRIES = 3;
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      console.log(`  airdropping ${AIRDROP_SOL} SOL to ${label} (attempt ${attempt})…`);
      const sig = await connection.requestAirdrop(
        keypair.publicKey,
        AIRDROP_SOL * LAMPORTS_PER_SOL,
      );
      const { blockhash, lastValidBlockHeight } =
        await connection.getLatestBlockhash('confirmed');
      await connection.confirmTransaction(
        { signature: sig, blockhash, lastValidBlockHeight },
        'confirmed',
      );
      console.log(`  ✓ airdrop confirmed — sig: ${sig.slice(0, 16)}…`);
      return;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (attempt === MAX_RETRIES) {
        console.warn(`  ✗ airdrop failed for ${label}: ${msg}`);
        console.warn('    (Devnet faucet may be rate-limited; fund manually at https://faucet.solana.com)');
      } else {
        console.warn(`  retrying in 5 s… (${msg})`);
        await new Promise((r) => setTimeout(r, 5_000));
      }
    }
  }
}

async function main() {
  const connection = getConnection();

  console.log('Generating keypairs…');
  const entries = LABELS.map((label) => ({
    label,
    keypair: Keypair.generate(),
  }));

  // Persist wallets file (contains private keys — never commit)
  const walletsData = entries.map(({ label, keypair }) => ({
    label,
    publicKey: keypair.publicKey.toBase58(),
    secretKey: Array.from(keypair.secretKey),
  }));
  fs.writeFileSync(WALLETS_FILE, JSON.stringify(walletsData, null, 2));
  console.log(`Keypairs saved to ${WALLETS_FILE}\n`);

  // Upsert into wallet_watchlist
  for (const { label, keypair } of entries) {
    await db
      .insert(walletWatchlist)
      .values({ address: keypair.publicKey.toBase58(), label })
      .onConflictDoNothing();
  }
  console.log('Inserted wallets into wallet_watchlist.\n');

  // Print addresses and airdrop
  console.log('Wallet addresses:');
  for (const { label, keypair } of entries) {
    console.log(`  ${label}: ${keypair.publicKey.toBase58()}`);
  }
  console.log('');

  console.log('Requesting airdrops (Devnet)…');
  for (const { label, keypair } of entries) {
    await airdropWithRetry(connection, keypair, label);
  }

  // Init paper trading balance in Redis (only if key doesn't exist)
  const existing = await redis.get(PAPER_BALANCE_KEY);
  if (existing === null) {
    await redis.set(PAPER_BALANCE_KEY, INITIAL_BALANCE_SOL.toFixed(9));
    console.log(`\nPaper balance initialised: ${INITIAL_BALANCE_SOL} SOL`);
  } else {
    console.log(`\nPaper balance already set: ${existing} SOL (unchanged)`);
  }

  console.log('Seed complete. Start the poller with: npm run poller');
  await redis.disconnect();
  await pgClient.end();
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
