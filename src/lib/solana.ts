import { Connection } from '@solana/web3.js';

let _connection: Connection | null = null;

export function getConnection(): Connection {
  if (!_connection) {
    const endpoint =
      process.env.SOLANA_RPC_URL ?? 'https://api.devnet.solana.com';
    _connection = new Connection(endpoint, {
      commitment: 'confirmed',
      confirmTransactionInitialTimeout: 60_000,
    });
  }
  return _connection;
}
