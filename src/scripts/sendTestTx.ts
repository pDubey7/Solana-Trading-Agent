/**
 * Creates an SPL token on Devnet, mints 1000 tokens to whale-1, then
 * transfers 100 tokens to whale-2.  The poller picks this up with a real
 * tokenMint value in wallet_events.
 *
 * Prerequisites:
 *   1. Run `npm run seed` first (creates wallets.json with funded keypairs)
 *   2. Start `npm run poller` in a separate terminal
 */
import 'dotenv/config';
import { Keypair, PublicKey, LAMPORTS_PER_SOL } from '@solana/web3.js';
import {
  createMint,
  getOrCreateAssociatedTokenAccount,
  mintTo,
  transfer,
} from '@solana/spl-token';
import * as fs from 'fs';
import * as path from 'path';
import { eq } from 'drizzle-orm';
import { db, pgClient } from '../db';
import { walletEvents } from '../db/schema';
import { getConnection } from '../lib/solana';

const WALLETS_FILE = path.resolve(process.cwd(), 'wallets.json');
const MINT_DECIMALS = 6;
const MINT_AMOUNT = 1_000 * 10 ** MINT_DECIMALS;   // 1 000 tokens
const TRANSFER_AMOUNT = 100 * 10 ** MINT_DECIMALS;  // 100 tokens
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

  const whale1 = Keypair.fromSecretKey(Uint8Array.from(w1.secretKey));
  const whale2 = Keypair.fromSecretKey(Uint8Array.from(w2.secretKey));
  const connection = getConnection();

  const balance = await connection.getBalance(whale1.publicKey);
  console.log(`whale-1 balance: ${(balance / LAMPORTS_PER_SOL).toFixed(4)} SOL`);
  if (balance < 0.05 * LAMPORTS_PER_SOL) {
    console.error('Insufficient balance. Run `npm run seed` to airdrop more SOL.');
    process.exit(1);
  }

  // 1. Create a new SPL token mint (whale-1 is the mint authority)
  console.log('\nCreating SPL token mint…');
  const mint = await createMint(
    connection,
    whale1,
    whale1.publicKey,
    null,
    MINT_DECIMALS,
  );
  console.log(`  Mint address: ${mint.toBase58()}`);

  // 2. Create associated token accounts for both wallets
  console.log('Creating associated token accounts…');
  const ata1 = await getOrCreateAssociatedTokenAccount(
    connection,
    whale1,
    mint,
    whale1.publicKey,
  );
  const ata2 = await getOrCreateAssociatedTokenAccount(
    connection,
    whale1,
    mint,
    whale2.publicKey,
  );
  console.log(`  whale-1 ATA: ${ata1.address.toBase58()}`);
  console.log(`  whale-2 ATA: ${ata2.address.toBase58()}`);

  // 3. Mint 1000 tokens to whale-1
  console.log('\nMinting 1 000 tokens to whale-1…');
  await mintTo(connection, whale1, mint, ata1.address, whale1, MINT_AMOUNT);
  console.log('  Done.');

  // 4. Transfer 100 tokens from whale-1 to whale-2
  console.log('\nTransferring 100 tokens from whale-1 → whale-2…');
  const signature = await transfer(
    connection,
    whale1,
    ata1.address,
    ata2.address,
    whale1,
    TRANSFER_AMOUNT,
  );

  console.log('Transaction confirmed!');
  console.log(`  Mint      : ${mint.toBase58()}`);
  console.log(`  Signature : ${signature}`);
  console.log(`  Explorer  : https://explorer.solana.com/tx/${signature}?cluster=devnet\n`);

  // 5. Wait for the poller to record the event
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
      console.log(`  wallet    : ${evt.walletAddress}`);
      console.log(`  action    : ${evt.action}`);
      console.log(`  tokenMint : ${evt.tokenMint ?? '(none)'}`);
      console.log(`  time      : ${evt.timestamp.toISOString()}`);
      found = true;
      break;
    }

    const remaining = Math.ceil((deadline - Date.now()) / 1000);
    process.stdout.write(`\r  still waiting… ${remaining} s remaining `);
  }

  if (!found) {
    console.log('\n✗ Timeout: poller did not record the event within 30 s.');
    console.log('  Make sure `npm run poller` is running and the DB/Redis are up.');
  }

  await pgClient.end();
}

main().catch((err) => {
  console.error('sendTestTx failed:', err);
  process.exit(1);
});
