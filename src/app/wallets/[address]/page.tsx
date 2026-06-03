'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import dynamic from 'next/dynamic';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge, RiskBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { truncate, fmtSol, fmtPct } from '@/lib/utils';

const CompareAreaChart = dynamic(
  () => import('@/components/Charts').then((m) => m.CompareAreaChart),
  { ssr: false, loading: () => <Skeleton className="h-full w-full" /> },
);
const PnlLineChart = dynamic(
  () => import('@/components/Charts').then((m) => m.PnlLineChart),
  { ssr: false, loading: () => <Skeleton className="h-full w-full" /> },
);

interface WalletScore {
  walletAddress: string;
  alphaScore: string | null;
  winRate: string | null;
  tradeCount: number | null;
  avgPnlSol: string | null;
  riskTier: string | null;
  earlyEntryScore: string | null;
  consistencyScore: string | null;
  sizingIntelligence: string | null;
  exitQuality: string | null;
  lastActiveAt: string | null;
}

interface PaperTrade {
  id: number;
  tokenMint: string;
  action: string;
  sizeSol: string;
  pnlSol: string | null;
  pnlUsd: string | null;
  status: string;
  openedAt: string;
  closedAt: string | null;
}

interface BacktestOutput {
  totalTrades: number;
  winRate: number;
  totalPnlSol: number;
  totalPnlUsd: number;
  sharpeRatio: number;
  maxDrawdownPct: number;
  agentPnl: number;
  walletPnl: number;
  outperformancePct: number;
  tradeLog: Array<{ token: string; action: string; sizeSol: number; pnlSol: number; agentAction: string; agentPnl: number }>;
}

function StatCard({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <Card>
      <CardHeader><CardTitle>{label}</CardTitle></CardHeader>
      <CardContent>
        <div className="text-2xl font-bold font-mono text-gray-100">{value}</div>
        {sub && <div className="text-xs text-gray-500 mt-1">{sub}</div>}
      </CardContent>
    </Card>
  );
}

export default function WalletDeepDivePage() {
  const { address } = useParams<{ address: string }>();
  const [score, setScore] = useState<WalletScore | null>(null);
  const [trades, setTrades] = useState<PaperTrade[]>([]);
  const [loading, setLoading] = useState(true);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [running, setRunning] = useState(false);
  const [backtest, setBacktest] = useState<BacktestOutput | null>(null);
  const [btError, setBtError] = useState('');

  useEffect(() => {
    if (!address) return;
    Promise.all([
      fetch(`/api/wallet/${address}/score`).then((r) => r.json()),
      fetch(`/api/wallet/${address}/trades`).then((r) => r.json()),
    ])
      .then(([s, t]) => {
        setScore(s.error ? null : s);
        setTrades(Array.isArray(t) ? t : []);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [address]);

  // Build cumulative PnL from closed trades
  const pnlData = trades
    .filter((t) => t.status === 'closed' && t.pnlSol != null)
    .sort((a, b) => new Date(a.openedAt).getTime() - new Date(b.openedAt).getTime())
    .reduce<{ label: string; pnl: number }[]>((acc, t, i) => {
      const prev = acc[i - 1]?.pnl ?? 0;
      return [...acc, { label: `T${i + 1}`, pnl: prev + parseFloat(t.pnlSol ?? '0') }];
    }, []);

  // Backtest compare chart
  const btChartData = backtest?.tradeLog
    .filter((t) => t.agentAction !== 'IGNORE')
    .reduce<{ label: string; agent: number; wallet: number }[]>((acc, t, i) => {
      const prev = acc[i - 1] ?? { agent: 0, wallet: 0 };
      return [
        ...acc,
        {
          label: `T${i + 1}`,
          agent: prev.agent + t.agentPnl,
          wallet: prev.wallet + t.pnlSol,
        },
      ];
    }, []) ?? [];

  async function runReplay() {
    if (!startDate || !endDate) return;
    setRunning(true);
    setBtError('');
    setBacktest(null);
    try {
      const res = await fetch('/api/backtest/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ walletAddress: address, startDate, endDate }),
      });
      const data = await res.json();
      if (data.error) setBtError(data.error);
      else setBacktest(data);
    } catch (e) {
      setBtError(String(e));
    } finally {
      setRunning(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-48" />
        <div className="grid grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-28" />)}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <h1 className="text-lg font-semibold font-mono">{truncate(address, 6)}</h1>
        {score?.riskTier && <RiskBadge tier={score.riskTier} />}
      </div>

      {/* Score cards */}
      {score ? (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <StatCard label="Alpha Score" value={fmtSol(score.alphaScore, 1)} />
            <StatCard
              label="Win Rate"
              value={fmtPct(parseFloat(score.winRate ?? '0') * 100)}
            />
            <StatCard label="Trades" value={String(score.tradeCount ?? 0)} />
            <StatCard label="Avg PnL" value={`${fmtSol(score.avgPnlSol)} SOL`} />
          </div>

          {/* Sub-score breakdown */}
          <Card>
            <CardHeader><CardTitle>Score Breakdown</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              {[
                { label: 'Early Entry', value: score.earlyEntryScore },
                { label: 'Consistency', value: score.consistencyScore },
                { label: 'Sizing Intel', value: score.sizingIntelligence },
                { label: 'Exit Quality', value: score.exitQuality },
              ].map(({ label, value }) => {
                const n = parseFloat(value ?? '0');
                return (
                  <div key={label} className="flex items-center gap-3">
                    <span className="text-xs text-gray-400 w-28 shrink-0">{label}</span>
                    <Progress value={n} max={100} className="flex-1" />
                    <span className="text-xs font-mono text-gray-300 w-10 text-right">{n.toFixed(0)}</span>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        </>
      ) : (
        <p className="text-sm text-gray-500">Score data unavailable for this wallet.</p>
      )}

      {/* Cumulative PnL chart */}
      {pnlData.length > 1 && (
        <Card>
          <CardHeader><CardTitle>Cumulative PnL (paper trades)</CardTitle></CardHeader>
          <CardContent className="h-48 pr-2">
            <PnlLineChart data={pnlData} />
          </CardContent>
        </Card>
      )}

      {/* Replay mode */}
      <Card>
        <CardHeader><CardTitle>Replay Mode (Backtest)</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <label className="text-xs text-gray-500">Start date</label>
              <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="w-40" />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-gray-500">End date</label>
              <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="w-40" />
            </div>
            <Button onClick={runReplay} disabled={running || !startDate || !endDate}>
              {running ? 'Running…' : 'Run Replay'}
            </Button>
          </div>

          {btError && <p className="text-xs text-red-400">{btError}</p>}

          {backtest && (
            <div className="space-y-4 pt-2">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {[
                  { label: 'Trades', value: String(backtest.totalTrades) },
                  { label: 'Win Rate', value: fmtPct(backtest.winRate * 100) },
                  { label: 'Agent PnL', value: `${fmtSol(backtest.agentPnl)} SOL` },
                  { label: 'Wallet PnL', value: `${fmtSol(backtest.walletPnl)} SOL` },
                ].map(({ label, value }) => (
                  <div key={label} className="rounded border border-gray-800 bg-gray-900/50 p-3">
                    <div className="text-xs text-gray-500 mb-1">{label}</div>
                    <div className="text-sm font-mono font-semibold text-gray-100">{value}</div>
                  </div>
                ))}
              </div>
              {btChartData.length > 1 && (
                <div className="h-48">
                  <CompareAreaChart data={btChartData} />
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
