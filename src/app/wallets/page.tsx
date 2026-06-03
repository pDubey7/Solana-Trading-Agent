'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge, RiskBadge } from '@/components/ui/badge';
import {
  Table, TableHeader, TableBody, TableRow, TableHead, TableCell,
} from '@/components/ui/table';
import { truncate, fmtSol, fmtPct } from '@/lib/utils';
import { Copy, Check, ArrowUpDown } from 'lucide-react';

interface WalletScore {
  walletAddress: string;
  alphaScore: string | null;
  winRate: string | null;
  tradeCount: number | null;
  avgPnlSol: string | null;
  riskTier: string | null;
  lastActiveAt: string | null;
}

type SortKey = keyof Pick<WalletScore, 'alphaScore' | 'winRate' | 'tradeCount' | 'avgPnlSol'>;

function CopyAddr({ addr }: { addr: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={(e) => {
        e.preventDefault();
        navigator.clipboard.writeText(addr);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
      className="ml-1 text-gray-600 hover:text-gray-300 transition-colors"
    >
      {copied ? <Check className="h-3 w-3 text-green-400" /> : <Copy className="h-3 w-3" />}
    </button>
  );
}

export default function WalletsPage() {
  const [wallets, setWallets] = useState<WalletScore[]>([]);
  const [loading, setLoading] = useState(true);
  const [sortKey, setSortKey] = useState<SortKey>('alphaScore');
  const [sortAsc, setSortAsc] = useState(false);

  useEffect(() => {
    fetch('/api/wallets/leaderboard')
      .then((r) => r.json())
      .then((d) => { setWallets(Array.isArray(d) ? d : []); setLoading(false); })
      .catch(() => setLoading(false));
  }, []);

  const toggleSort = useCallback((key: SortKey) => {
    if (sortKey === key) setSortAsc((a) => !a);
    else { setSortKey(key); setSortAsc(false); }
  }, [sortKey]);

  const sorted = [...wallets].sort((a, b) => {
    const av = parseFloat(a[sortKey] as string ?? '0');
    const bv = parseFloat(b[sortKey] as string ?? '0');
    return sortAsc ? av - bv : bv - av;
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold">Wallet Leaderboard</h1>
        <Badge variant="default">{wallets.length} wallets tracked</Badge>
      </div>

      <Card>
        <CardContent className="p-0">
          {loading ? (
            <div className="p-5 space-y-3">
              {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}
            </div>
          ) : wallets.length === 0 ? (
            <div className="p-8 text-center text-sm text-gray-500">
              No wallet scores yet — run <code className="font-mono">npm run scores</code> to compute them.
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Address</TableHead>
                  <TableHead
                    className="cursor-pointer select-none hover:text-gray-300"
                    onClick={() => toggleSort('alphaScore')}
                  >
                    <span className="flex items-center gap-1">
                      Alpha Score <ArrowUpDown className="h-3 w-3" />
                    </span>
                  </TableHead>
                  <TableHead
                    className="cursor-pointer select-none hover:text-gray-300"
                    onClick={() => toggleSort('winRate')}
                  >
                    <span className="flex items-center gap-1">
                      Win Rate <ArrowUpDown className="h-3 w-3" />
                    </span>
                  </TableHead>
                  <TableHead
                    className="cursor-pointer select-none hover:text-gray-300"
                    onClick={() => toggleSort('tradeCount')}
                  >
                    <span className="flex items-center gap-1">
                      Trades <ArrowUpDown className="h-3 w-3" />
                    </span>
                  </TableHead>
                  <TableHead
                    className="cursor-pointer select-none hover:text-gray-300"
                    onClick={() => toggleSort('avgPnlSol')}
                  >
                    <span className="flex items-center gap-1">
                      Avg PnL <ArrowUpDown className="h-3 w-3" />
                    </span>
                  </TableHead>
                  <TableHead>Risk</TableHead>
                  <TableHead>Last Active</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sorted.map((w) => (
                  <TableRow key={w.walletAddress}>
                    <TableCell>
                      <div className="flex items-center gap-1">
                        <Link
                          href={`/wallets/${w.walletAddress}`}
                          className="font-mono text-indigo-400 hover:text-indigo-300 transition-colors"
                        >
                          {truncate(w.walletAddress)}
                        </Link>
                        <CopyAddr addr={w.walletAddress} />
                      </div>
                    </TableCell>
                    <TableCell>
                      <span className={parseFloat(w.alphaScore ?? '0') >= 50 ? 'text-green-400' : 'text-gray-300'}>
                        {fmtSol(w.alphaScore, 1)}
                      </span>
                    </TableCell>
                    <TableCell className="font-mono">
                      {fmtPct(parseFloat(w.winRate ?? '0') * 100)}
                    </TableCell>
                    <TableCell className="font-mono">{w.tradeCount ?? 0}</TableCell>
                    <TableCell className={`font-mono ${parseFloat(w.avgPnlSol ?? '0') >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                      {fmtSol(w.avgPnlSol)}
                    </TableCell>
                    <TableCell><RiskBadge tier={w.riskTier} /></TableCell>
                    <TableCell className="text-gray-500 text-xs">
                      {w.lastActiveAt ? new Date(w.lastActiveAt).toLocaleDateString() : '—'}
                    </TableCell>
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
