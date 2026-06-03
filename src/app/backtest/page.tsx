'use client';

import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table, TableHeader, TableBody, TableRow, TableHead, TableCell,
} from '@/components/ui/table';
import { truncate, fmtSol, fmtPct } from '@/lib/utils';

const PnlAreaChart = dynamic(
  () => import('@/components/Charts').then((m) => m.PnlAreaChart),
  { ssr: false, loading: () => <Skeleton className="h-full w-full" /> },
);

interface WalletScore {
  walletAddress: string;
  alphaScore: string | null;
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
  tradeLog: Array<{
    token: string;
    action: string;
    sizeSol: number;
    pnlSol: number;
    agentAction: string;
    agentPnl: number;
  }>;
}

export default function BacktestPage() {
  const [wallets, setWallets] = useState<WalletScore[]>([]);
  const [walletAddr, setWalletAddr] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<BacktestOutput | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/api/wallets/leaderboard')
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d)) {
          setWallets(d);
          if (d[0]) setWalletAddr(d[0].walletAddress);
        }
      })
      .catch(() => {});
  }, []);

  async function run() {
    if (!walletAddr || !startDate || !endDate) return;
    setRunning(true);
    setError('');
    setResult(null);
    try {
      const res = await fetch('/api/backtest/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ walletAddress: walletAddr, startDate, endDate }),
      });
      const data = await res.json();
      if (data.error) setError(data.error);
      else setResult(data);
    } catch (e) {
      setError(String(e));
    } finally {
      setRunning(false);
    }
  }

  // Build cumulative agent PnL series for area chart
  const chartData = result?.tradeLog
    .filter((t) => t.agentAction !== 'IGNORE')
    .reduce<{ label: string; pnl: number }[]>((acc, t, i) => {
      const prev = acc[i - 1]?.pnl ?? 0;
      return [...acc, { label: `T${i + 1}`, pnl: prev + t.agentPnl }];
    }, []) ?? [];

  return (
    <div className="space-y-6">
      <h1 className="text-lg font-semibold">Backtest Runner</h1>

      {/* Config panel */}
      <Card>
        <CardHeader><CardTitle>Configuration</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1 flex-1 min-w-48">
              <label className="text-xs text-gray-500">Wallet</label>
              <Select value={walletAddr} onChange={(e) => setWalletAddr(e.target.value)}>
                {wallets.length === 0 && <option value="">No wallets available</option>}
                {wallets.map((w) => (
                  <option key={w.walletAddress} value={w.walletAddress}>
                    {truncate(w.walletAddress)} (α={parseFloat(w.alphaScore ?? '0').toFixed(0)})
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1">
              <label className="text-xs text-gray-500">Start date</label>
              <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="w-40" />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-gray-500">End date</label>
              <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="w-40" />
            </div>
            <Button onClick={run} disabled={running || !walletAddr || !startDate || !endDate} size="md">
              {running ? (
                <span className="flex items-center gap-2">
                  <span className="h-3 w-3 rounded-full border-2 border-white/40 border-t-white animate-spin" />
                  Running…
                </span>
              ) : (
                'Run Backtest'
              )}
            </Button>
          </div>
          {error && <p className="text-xs text-red-400 mt-1">{error}</p>}
        </CardContent>
      </Card>

      {/* Results */}
      {result && (
        <div className="space-y-4">
          {/* Stat cards */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {[
              { label: 'Win Rate', value: fmtPct(result.winRate * 100), positive: result.winRate >= 0.5 },
              { label: 'Sharpe Ratio', value: result.sharpeRatio.toFixed(2), positive: result.sharpeRatio > 0 },
              { label: 'Max Drawdown', value: fmtPct(result.maxDrawdownPct), positive: result.maxDrawdownPct < 20 },
              { label: 'Total PnL', value: `${fmtSol(result.totalPnlSol)} SOL`, positive: result.totalPnlSol >= 0 },
            ].map(({ label, value, positive }) => (
              <Card key={label}>
                <CardHeader><CardTitle>{label}</CardTitle></CardHeader>
                <CardContent>
                  <div className={`text-2xl font-bold font-mono ${positive ? 'text-green-400' : 'text-red-400'}`}>
                    {value}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          {/* Summary stats */}
          <div className="grid grid-cols-3 gap-4">
            {[
              { label: 'Agent PnL', value: `${fmtSol(result.agentPnl)} SOL` },
              { label: 'Wallet PnL', value: `${fmtSol(result.walletPnl)} SOL` },
              { label: 'Outperformance', value: fmtPct(result.outperformancePct) },
            ].map(({ label, value }) => (
              <div key={label} className="rounded border border-gray-800 bg-gray-900/40 p-3">
                <div className="text-xs text-gray-500 mb-1">{label}</div>
                <div className="font-mono text-sm font-semibold text-gray-100">{value}</div>
              </div>
            ))}
          </div>

          {/* Cumulative PnL chart */}
          {chartData.length > 1 && (
            <Card>
              <CardHeader><CardTitle>Cumulative Agent PnL</CardTitle></CardHeader>
              <CardContent className="h-48 pr-2">
                <PnlAreaChart data={chartData} />
              </CardContent>
            </Card>
          )}

          {/* Trade log table */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center justify-between">
                <span>Trade Log</span>
                <Badge variant="default">{result.totalTrades} trades</Badge>
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Token</TableHead>
                    <TableHead>Wallet Action</TableHead>
                    <TableHead>Agent Action</TableHead>
                    <TableHead>Agent PnL</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {result.tradeLog.slice(0, 50).map((t, i) => (
                    <TableRow key={i}>
                      <TableCell className="font-mono text-xs text-gray-400">
                        {truncate(t.token)}
                      </TableCell>
                      <TableCell>
                        <Badge variant={t.action === 'buy' ? 'buy' : 'sell'}>
                          {t.action}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            t.agentAction === 'BUY' || t.agentAction === 'SELL_FORCED'
                              ? t.agentAction === 'BUY' ? 'buy' : 'sell'
                              : t.agentAction === 'SELL'
                                ? 'sell'
                                : 'ignore'
                          }
                        >
                          {t.agentAction}
                        </Badge>
                      </TableCell>
                      <TableCell
                        className={`font-mono text-xs ${t.agentPnl > 0 ? 'text-green-400' : t.agentPnl < 0 ? 'text-red-400' : 'text-gray-500'}`}
                      >
                        {t.agentPnl !== 0 ? `${t.agentPnl > 0 ? '+' : ''}${fmtSol(t.agentPnl)}` : '—'}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
