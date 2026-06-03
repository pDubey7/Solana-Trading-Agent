'use client';

import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge, ActionBadge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { truncate, timeAgo, fmtSol, fmtConfidence } from '@/lib/utils';
import { TrendingUp, TrendingDown, Copy, Check } from 'lucide-react';

// Agent pipeline stages
const AGENTS = ['Scout', 'Analyst', 'Strategy', 'Risk'] as const;

interface BalanceData {
  balanceSol: number;
  initialSol: number;
  pnlSol: number;
  pnlPct: number;
}

interface WalletEvent {
  walletAddress: string;
  tokenMint: string | null;
  action: 'buy' | 'sell';
  amountSol: string;
  timestamp?: string;
  signature?: string;
}

interface DecisionEvent {
  tokenMint: string;
  action: string;
  confidence: number;
  claudeCalled: boolean;
  finalSizeSol: number;
  approved: boolean;
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={() => {
        navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
      className="ml-1 text-gray-600 hover:text-gray-300 transition-colors"
    >
      {copied ? <Check className="h-3 w-3 text-green-400" /> : <Copy className="h-3 w-3" />}
    </button>
  );
}

function useSSE<T>(url: string, max = 25) {
  const [items, setItems] = useState<T[]>([]);
  useEffect(() => {
    const es = new EventSource(url);
    es.onmessage = (e) => {
      try {
        const data = JSON.parse(e.data) as T;
        setItems((prev) => [data, ...prev].slice(0, max));
      } catch {}
    };
    return () => es.close();
  }, [url, max]);
  return items;
}

export default function DashboardPage() {
  const [balance, setBalance] = useState<BalanceData | null>(null);
  const [balanceLoading, setBalanceLoading] = useState(true);
  const walletEvents = useSSE<WalletEvent>('/api/stream/events');
  const decisionEvents = useSSE<DecisionEvent>('/api/stream/decisions');

  useEffect(() => {
    fetch('/api/paper/balance')
      .then((r) => r.json())
      .then((d) => {
        setBalance(d);
        setBalanceLoading(false);
      })
      .catch(() => setBalanceLoading(false));

    const interval = setInterval(() => {
      fetch('/api/paper/balance')
        .then((r) => r.json())
        .then(setBalance)
        .catch(() => {});
    }, 15_000);
    return () => clearInterval(interval);
  }, []);

  const pnlPositive = (balance?.pnlSol ?? 0) >= 0;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold text-gray-100">Live Command Center</h1>
        <div className="flex items-center gap-2 text-xs text-gray-500">
          <span className="h-2 w-2 rounded-full bg-green-500 animate-pulse" />
          Streaming live
        </div>
      </div>

      {/* Top row: balance + agent status */}
      <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
        {/* Paper Balance */}
        <Card className="md:col-span-2">
          <CardHeader>
            <CardTitle>Paper Balance</CardTitle>
          </CardHeader>
          <CardContent>
            {balanceLoading ? (
              <div className="space-y-2">
                <Skeleton className="h-8 w-32" />
                <Skeleton className="h-4 w-20" />
              </div>
            ) : balance ? (
              <>
                <div className="text-3xl font-bold font-mono text-gray-100">
                  {fmtSol(balance.balanceSol)} SOL
                </div>
                <div className={`flex items-center gap-1 mt-1 text-sm font-mono ${pnlPositive ? 'text-green-400' : 'text-red-400'}`}>
                  {pnlPositive ? <TrendingUp className="h-4 w-4" /> : <TrendingDown className="h-4 w-4" />}
                  {pnlPositive ? '+' : ''}{fmtSol(balance.pnlSol)} SOL ({pnlPositive ? '+' : ''}{balance.pnlPct.toFixed(2)}%)
                </div>
                <div className="mt-2 text-xs text-gray-500">
                  Initial: {fmtSol(balance.initialSol)} SOL
                </div>
              </>
            ) : (
              <p className="text-xs text-gray-500">Unavailable</p>
            )}
          </CardContent>
        </Card>

        {/* Agent pipeline status */}
        {AGENTS.map((name) => (
          <Card key={name}>
            <CardHeader>
              <CardTitle>{name} Agent</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-green-500 animate-pulse" />
                <span className="text-xs text-gray-400">running</span>
              </div>
              <p className="mt-2 text-xs text-gray-600">
                {name === 'Scout' && 'Monitors wallet events'}
                {name === 'Analyst' && 'Scores tokens & volume'}
                {name === 'Strategy' && 'AI trade decisions'}
                {name === 'Risk' && 'Size & loss limits'}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Live feeds */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Event feed */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center justify-between">
              <span>Live Events</span>
              <span className="text-gray-600 normal-case text-xs font-normal">
                {walletEvents.length} received
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <div className="divide-y divide-gray-800/60 max-h-80 overflow-y-auto">
              {walletEvents.length === 0 ? (
                <div className="px-5 py-8 text-center text-sm text-gray-600">
                  Waiting for wallet events…
                </div>
              ) : (
                walletEvents.map((ev, i) => (
                  <div key={i} className="flex items-center justify-between px-5 py-2.5 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <ActionBadge action={ev.action} />
                      <span className="font-mono text-gray-400 truncate">
                        {truncate(ev.walletAddress)}
                      </span>
                      <CopyButton text={ev.walletAddress} />
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-mono text-gray-300">
                        {fmtSol(ev.amountSol)} SOL
                      </span>
                      <span className="text-gray-600">
                        {ev.timestamp ? timeAgo(ev.timestamp) : 'just now'}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>

        {/* Decision feed */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center justify-between">
              <span>Agent Decisions</span>
              <span className="text-gray-600 normal-case text-xs font-normal">
                {decisionEvents.length} received
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <div className="divide-y divide-gray-800/60 max-h-80 overflow-y-auto">
              {decisionEvents.length === 0 ? (
                <div className="px-5 py-8 text-center text-sm text-gray-600">
                  Waiting for agent decisions…
                </div>
              ) : (
                decisionEvents.map((d, i) => (
                  <div key={i} className="flex items-center justify-between px-5 py-2.5 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <ActionBadge action={d.action} />
                      <span className="font-mono text-gray-400 truncate">
                        {truncate(d.tokenMint ?? '')}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono text-gray-300">
                        {fmtConfidence(d.confidence)}
                      </span>
                      <Badge variant={d.claudeCalled ? 'info' : 'default'} className="text-xs">
                        {d.claudeCalled ? 'AI' : 'rule'}
                      </Badge>
                      {d.approved && (
                        <Badge variant="success" className="text-xs">approved</Badge>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
