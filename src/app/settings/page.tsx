'use client';

import { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table, TableHeader, TableBody, TableRow, TableHead, TableCell,
} from '@/components/ui/table';
import { truncate, timeAgo } from '@/lib/utils';

interface Stats {
  callsToday: number;
  dailyLimit: number;
  decisionsToday: number;
  approvedToday: number;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  model: string;
}

interface WatchlistEntry {
  id: number;
  address: string;
  label: string;
  addedAt: string;
}

function ConfigRow({ label, value, mono = false }: { label: string; value: React.ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-center justify-between py-2.5 border-b border-gray-800/60 last:border-0">
      <span className="text-sm text-gray-400">{label}</span>
      <span className={`text-sm font-medium text-gray-100 ${mono ? 'font-mono' : ''}`}>{value}</span>
    </div>
  );
}

export default function SettingsPage() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [watchlist, setWatchlist] = useState<WatchlistEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [newAddr, setNewAddr] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState('');
  const [addSuccess, setAddSuccess] = useState('');

  useEffect(() => {
    Promise.all([
      fetch('/api/agent/stats').then((r) => r.json()),
      fetch('/api/wallets/list').then((r) => r.json()),
    ])
      .then(([s, w]) => {
        setStats(s.error ? null : s);
        setWatchlist(Array.isArray(w) ? w : []);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  async function addWallet() {
    if (!newAddr || !newLabel) return;
    setAdding(true);
    setAddError('');
    setAddSuccess('');
    try {
      const res = await fetch('/api/wallets/add', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address: newAddr.trim(), label: newLabel.trim() }),
      });
      const data = await res.json();
      if (data.error) {
        setAddError(data.error);
      } else {
        setWatchlist((prev) => [data, ...prev]);
        setNewAddr('');
        setNewLabel('');
        setAddSuccess(`Added ${newLabel}`);
        setTimeout(() => setAddSuccess(''), 3000);
      }
    } catch (e) {
      setAddError(String(e));
    } finally {
      setAdding(false);
    }
  }

  const aiUsagePct = stats ? Math.min(100, (stats.callsToday / stats.dailyLimit) * 100) : 0;

  return (
    <div className="space-y-6">
      <h1 className="text-lg font-semibold">Settings & Configuration</h1>

      <div className="grid md:grid-cols-2 gap-6">
        {/* Config display */}
        <Card>
          <CardHeader><CardTitle>System Configuration</CardTitle></CardHeader>
          <CardContent>
            {loading ? (
              <div className="space-y-2">
                {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-8 w-full" />)}
              </div>
            ) : (
              <>
                <ConfigRow label="Network" value={<Badge variant="devnet">Devnet</Badge>} />
                <ConfigRow
                  label="Execution Mode"
                  value={
                    <Badge variant="warning">
                      {process.env.NEXT_PUBLIC_EXECUTION_MODE ?? 'paper'}
                    </Badge>
                  }
                />
                <ConfigRow label="AI Model" value={stats?.model ?? '—'} mono />
                <ConfigRow
                  label="Daily AI calls"
                  value={
                    <span className={aiUsagePct > 80 ? 'text-red-400' : aiUsagePct > 50 ? 'text-yellow-400' : 'text-green-400'}>
                      {stats?.callsToday ?? 0} / {stats?.dailyLimit ?? 200}
                    </span>
                  }
                  mono
                />
                <ConfigRow label="Decisions today" value={stats?.decisionsToday ?? 0} mono />
                <ConfigRow label="Approved today" value={stats?.approvedToday ?? 0} mono />
                <ConfigRow
                  label="Est. AI cost"
                  value={`$${stats?.estimatedCostUsd?.toFixed(4) ?? '0.0000'}`}
                  mono
                />
                <ConfigRow
                  label="Token usage"
                  value={`${(stats?.inputTokens ?? 0).toLocaleString()}in / ${(stats?.outputTokens ?? 0).toLocaleString()}out`}
                  mono
                />
              </>
            )}
          </CardContent>
        </Card>

        {/* Add wallet form */}
        <Card>
          <CardHeader><CardTitle>Add Watched Wallet</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1">
              <label className="text-xs text-gray-500">Wallet address</label>
              <Input
                placeholder="Solana public key (base58)"
                value={newAddr}
                onChange={(e) => setNewAddr(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-gray-500">Label</label>
              <Input
                placeholder="e.g. whale-4"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
              />
            </div>
            <Button
              onClick={addWallet}
              disabled={adding || !newAddr || !newLabel}
              className="w-full"
            >
              {adding ? 'Adding…' : 'Add Wallet'}
            </Button>
            {addError && <p className="text-xs text-red-400">{addError}</p>}
            {addSuccess && <p className="text-xs text-green-400">{addSuccess}</p>}
          </CardContent>
        </Card>
      </div>

      {/* Watchlist */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center justify-between">
            <span>Watched Wallets</span>
            <Badge variant="default">{watchlist.length}</Badge>
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="p-5 space-y-2">
              {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}
            </div>
          ) : watchlist.length === 0 ? (
            <div className="p-8 text-center text-sm text-gray-500">
              No wallets in watchlist. Add one above or run <code className="font-mono">npm run seed</code>.
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Address</TableHead>
                  <TableHead>Label</TableHead>
                  <TableHead>Added</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {watchlist.map((w) => (
                  <TableRow key={w.id}>
                    <TableCell className="font-mono text-xs text-indigo-400">
                      {truncate(w.address, 6)}
                    </TableCell>
                    <TableCell className="text-gray-300">{w.label}</TableCell>
                    <TableCell className="text-gray-500 text-xs">{timeAgo(w.addedAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
