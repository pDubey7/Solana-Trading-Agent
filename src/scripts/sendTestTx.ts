/**
 * Sends 0.1 SOL from whale-1 to whale-2 on Devnet, then waits up to 30 s
 * for the poller to record the transaction in wallet_events.
 *
 * Prerequisites:
 *   1. Run `npm run seed` first (creates wallets.json)
 *   2. Start `npm run poller` in a separate terminal
 */
import 'dotenv/config';
import {
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  LAMPORTS_PER_SOL,
  sendAndConfirmTransaction,
} from '@solana/web3.js';
import * as fs from 'fs';
import * as path from 'path';
import { eq } from 'drizzle-orm';
import { db, pgClient } from '../db';
import { walletEvents } from '../db/schema';
import { getConnection } from '../lib/solana';

const WALLETS_FILE = path.resolve(process.cwd(), 'wallets.json');
const SEND_AMOUNT_SOL = 0.1;
const POLL_TIMEOUT_MS = 30_000;
const POLL_INTERVAL_MS = 2_000;

async function main() {
  if (!fs.existsSync(WALLETS_FILE)) {
    console.error('wallets.json not found. Run `npm run seed` first.');
    process.exit(1);
  }

  const wallets: Array<{ label: string; publicKey: string; secretKey: number[] }> =
    JSON.parse(fs.readFileSync(WALLETS_FILE, 'utf-8'));

  const w1 = wallets.find((w) => w.label === 'whale-1');
  const w2 = wallets.find((w) => w.label === 'whale-2');

  if (!w1 || !w2) {
    console.error('Could not find whale-1 / whale-2 in wallets.json. Re-run `npm run seed`.');
    process.exit(1);
  }

  const keypair1 = Keypair.fromSecretKey(Uint8Array.from(w1.secretKey));
  const pubkey2 = new PublicKey(w2.publicKey);
  const connection = getConnection();

  // Check balance first
  const balance = await connection.getBalance(keypair1.publicKey);
  console.log(
    `whale-1 balance: ${(balance / LAMPORTS_PER_SOL).toFixed(4)} SOL`,
  );
  if (balance < SEND_AMOUNT_SOL * LAMPORTS_PER_SOL + 5_000) {
    console.error(
      'Insufficient balance. Run `npm run seed` to airdrop more SOL.',
    );
    process.exit(1);
  }

  // Build and send the transfer
  console.log(
    `\nSending ${SEND_AMOUNT_SOL} SOL from whale-1 → whale-2 on Devnet…`,
  );

  const tx = new Transaction().add(
    SystemProgram.transfer({
      fromPubkey: keypair1.publicKey,
      toPubkey: pubkey2,
      lamports: SEND_AMOUNT_SOL * LAMPORTS_PER_SOL,
    }),
  );

  const signature = await sendAndConfirmTransaction(connection, tx, [keypair1], {
    commitment: 'confirmed',
  });

  console.log(`Transaction confirmed!`);
  console.log(`  Signature : ${signature}`);
  console.log(
    `  Explorer  : https://explorer.solana.com/tx/${signature}?cluster=devnet\n`,
  );

  // Wait for the poller to record the event
  console.log(`Waiting up to ${POLL_TIMEOUT_MS / 1000} s for the poller to record the event…`);
  console.log('(Make sure `npm run poller` is running in another terminal)\n');

  const deadline = Date.now() + POLL_TIMEOUT_MS;
  let found = false;

  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));

    const rows = await db
      .select()
      .from(walletEvents)
      .where(eq(walletEvents.signature, signature))
      .limit(1);

    if (rows.length > 0) {
      const evt = rows[0];
      console.log('✓ Poller picked up the transaction!');
      console.log(`  wallet : ${evt.walletAddress}`);
      console.log(`  action : ${evt.action}`);
      console.log(`  SOL    : ${evt.amountSol}`);
      console.log(`  time   : ${evt.timestamp.toISOString()}`);
      found = true;
      break;
    }

    const remaining = Math.ceil((deadline - Date.now()) / 1000);
    process.stdout.write(`\r  still waiting… ${remaining} s remaining `);
  }

  if (!found) {
    console.log('\n✗ Timeout: poller did not record the event within 30 s.');
    console.log(
      '  Make sure `npm run poller` is running and the DB/Redis are up.',
    );
  }

  await pgClient.end();
}

main().catch((err) => {
  console.error('sendTestTx failed:', err);
  process.exit(1);
});
