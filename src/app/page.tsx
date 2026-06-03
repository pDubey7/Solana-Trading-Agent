import { desc } from 'drizzle-orm';
import { db } from '@/db';
import {
  walletWatchlist,
  walletEvents,
  agentDecisions,
  type WalletWatchlist,
  type WalletEvent,
  type AgentDecision,
} from '@/db/schema';

async function fetchData() {
  try {
    const [wallets, events, decisions] = await Promise.all([
      db.select().from(walletWatchlist).orderBy(walletWatchlist.addedAt),
      db
        .select()
        .from(walletEvents)
        .orderBy(desc(walletEvents.timestamp))
        .limit(20),
      db
        .select()
        .from(agentDecisions)
        .orderBy(desc(agentDecisions.createdAt))
        .limit(10),
    ]);
    return { wallets, events, decisions, error: null };
  } catch {
    return { wallets: [], events: [], decisions: [], error: 'DB unavailable' };
  }
}

function Badge({
  text,
  variant,
}: {
  text: string;
  variant: 'green' | 'red' | 'gray';
}) {
  const cls = {
    green: 'bg-green-900 text-green-300 border-green-700',
    red: 'bg-red-900 text-red-300 border-red-700',
    gray: 'bg-gray-800 text-gray-400 border-gray-600',
  }[variant];
  return (
    <span className={`text-xs font-mono border rounded px-1.5 py-0.5 ${cls}`}>
      {text}
    </span>
  );
}

function shortenAddress(addr: string) {
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

export default async function HomePage() {
  const { wallets, events, decisions, error } = await fetchData();

  return (
    <main className="min-h-screen p-6 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Solana Trading Agent
          </h1>
          <p className="text-gray-500 text-sm mt-1">
            Devnet wallet watcher &amp; signal dashboard
          </p>
        </div>
        <div className="flex gap-2">
          <Badge text="DEVNET" variant="gray" />
          <a
            href="/api/health"
            className="text-xs text-gray-400 hover:text-white underline underline-offset-2"
          >
            health
          </a>
        </div>
      </div>

      {error && (
        <div className="mb-6 rounded-lg border border-red-800 bg-red-950 p-4 text-red-300 text-sm">
          <strong>Database unavailable:</strong> {error}
          <br />
          Run <code className="font-mono">docker compose up -d</code> then{' '}
          <code className="font-mono">npm run db:migrate</code>.
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Watched Wallets */}
        <section className="bg-gray-900 rounded-xl border border-gray-800 p-4">
          <h2 className="text-sm font-semibold text-gray-400 uppercase tracking-wider mb-3">
            Watched Wallets ({wallets.length})
          </h2>
          {wallets.length === 0 ? (
            <p className="text-gray-600 text-sm">
              Run <code className="font-mono">npm run seed</code>
            </p>
          ) : (
            <ul className="space-y-3">
              {(wallets as WalletWatchlist[]).map((w) => (
                <li key={w.id} className="flex items-center justify-between gap-2">
                  <span className="text-green-400 font-medium text-sm">
                    {w.label}
                  </span>
                  <a
                    href={`https://explorer.solana.com/address/${w.address}?cluster=devnet`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-mono text-xs text-gray-400 hover:text-white"
                  >
                    {shortenAddress(w.address)}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Recent Events */}
        <section className="lg:col-span-2 bg-gray-900 rounded-xl border border-gray-800 p-4">
          <h2 className="text-sm font-semibold text-gray-400 uppercase tracking-wider mb-3">
            Recent Events ({events.length})
          </h2>
          {events.length === 0 ? (
            <p className="text-gray-600 text-sm">
              Start poller: <code className="font-mono">npm run poller</code>
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-gray-500 text-xs uppercase border-b border-gray-800">
                    <th className="text-left pb-2 pr-4">Action</th>
                    <th className="text-left pb-2 pr-4">Wallet</th>
                    <th className="text-right pb-2 pr-4">SOL</th>
                    <th className="text-left pb-2 pr-4">Token</th>
                    <th className="text-left pb-2">Time</th>
                  </tr>
                </thead>
                <tbody>
                  {(events as WalletEvent[]).map((e) => (
                    <tr
                      key={e.id}
                      className="border-b border-gray-800/50 hover:bg-gray-800/30"
                    >
                      <td className="py-2 pr-4">
                        <Badge
                          text={e.action.toUpperCase()}
                          variant={e.action === 'buy' ? 'green' : 'red'}
                        />
                      </td>
                      <td className="py-2 pr-4 font-mono text-xs text-gray-400">
                        {shortenAddress(e.walletAddress)}
                      </td>
                      <td className="py-2 pr-4 text-right font-mono text-xs">
                        {parseFloat(String(e.amountSol)).toFixed(4)}
                      </td>
                      <td className="py-2 pr-4 font-mono text-xs text-gray-500">
                        {e.tokenMint ? shortenAddress(e.tokenMint) : '—'}
                      </td>
                      <td className="py-2 text-xs text-gray-500">
                        {new Date(e.timestamp).toLocaleTimeString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Agent Decisions */}
        <section className="lg:col-span-3 bg-gray-900 rounded-xl border border-gray-800 p-4">
          <h2 className="text-sm font-semibold text-gray-400 uppercase tracking-wider mb-3">
            Agent Decisions ({decisions.length})
          </h2>
          {decisions.length === 0 ? (
            <p className="text-gray-600 text-sm">
              No decisions yet. Plug in the agent logic and set{' '}
              <code className="font-mono">ANTHROPIC_API_KEY</code>.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-gray-500 text-xs uppercase border-b border-gray-800">
                    <th className="text-left pb-2 pr-4">Action</th>
                    <th className="text-right pb-2 pr-4">Size (SOL)</th>
                    <th className="text-right pb-2 pr-4">Confidence</th>
                    <th className="text-left pb-2">Created</th>
                  </tr>
                </thead>
                <tbody>
                  {(decisions as AgentDecision[]).map((d) => (
                    <tr
                      key={d.id}
                      className="border-b border-gray-800/50 hover:bg-gray-800/30"
                    >
                      <td className="py-2 pr-4 font-mono text-xs">{d.action}</td>
                      <td className="py-2 pr-4 text-right font-mono text-xs">
                        {parseFloat(String(d.sizeSol)).toFixed(4)}
                      </td>
                      <td className="py-2 pr-4 text-right font-mono text-xs">
                        {(parseFloat(String(d.confidence)) * 100).toFixed(1)}%
                      </td>
                      <td className="py-2 text-xs text-gray-500">
                        {new Date(d.createdAt).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <footer className="mt-8 text-gray-700 text-xs text-center">
        solana-trading-agent &mdash; Devnet only &mdash;{' '}
        {new Date().toLocaleDateString()}
      </footer>
    </main>
  );
}
