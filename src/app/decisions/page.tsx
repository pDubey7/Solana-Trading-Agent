'use client';

import { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge, ActionBadge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table, TableHeader, TableBody, TableRow, TableHead, TableCell,
} from '@/components/ui/table';
import { truncate, fmtSol, fmtConfidence, timeAgo } from '@/lib/utils';
import { ChevronDown, ChevronRight } from 'lucide-react';

interface ReasoningJson {
  reasoning?: string[];
  ignoreReason?: string;
  riskReason?: string;
}

interface Decision {
  id: number;
  walletAddress: string | null;
  tokenMint: string | null;
  action: string;
  sizeSol: string;
  confidence: string;
  approved: boolean;
  inputTokens: number | null;
  outputTokens: number | null;
  reasoningJson: ReasoningJson | null;
  createdAt: string;
}

function ExplainCard({ d }: { d: Decision }) {
  const rj = d.reasoningJson ?? {};
  const reasoning: string[] = Array.isArray(rj.reasoning) ? rj.reasoning : [];
  const confidence = parseFloat(d.confidence) <= 1
    ? parseFloat(d.confidence) * 100
    : parseFloat(d.confidence);

  return (
    <div className="mx-4 mb-3 rounded border border-gray-700 bg-gray-950 p-4 space-y-3">
      <p className="text-sm font-medium text-gray-300">
        Agent decided{' '}
        <span className={d.action === 'BUY' ? 'text-green-400' : d.action === 'SELL' ? 'text-red-400' : 'text-gray-400'}>
          {d.action}
        </span>{' '}
        on <span className="font-mono text-indigo-400">{truncate(d.tokenMint ?? '—')}</span> because:
      </p>

      {reasoning.length > 0 ? (
        <ul className="space-y-1 text-sm text-gray-400 list-none pl-0">
          {reasoning.map((r, i) => (
            <li key={i} className="flex gap-2">
              <span className="text-gray-600">•</span>
              <span>{r}</span>
            </li>
          ))}
        </ul>
      ) : (
        rj.ignoreReason && (
          <p className="text-sm text-gray-500">Ignored: <code className="text-gray-400">{rj.ignoreReason}</code></p>
        )
      )}

      <div className="flex flex-wrap gap-3 pt-1 border-t border-gray-800 text-xs text-gray-500">
        <span>Confidence: <span className="text-gray-300 font-mono">{confidence.toFixed(0)}%</span></span>
        <span>Risk: <span className="text-gray-300">{rj.riskReason ?? '—'}</span></span>
        <span>Tokens: <span className="text-gray-300 font-mono">{(d.inputTokens ?? 0) + (d.outputTokens ?? 0)}</span></span>
      </div>
    </div>
  );
}

export default function DecisionsPage() {
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());

  useEffect(() => {
    fetch('/api/decisions/recent')
      .then((r) => r.json())
      .then((d) => { setDecisions(Array.isArray(d) ? d : []); setLoading(false); })
      .catch(() => setLoading(false));
  }, []);

  function toggle(id: number) {
    setExpanded((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold">Decision Log</h1>
        <Badge variant="default">{decisions.length} decisions</Badge>
      </div>

      <Card>
        <CardContent className="p-0">
          {loading ? (
            <div className="p-5 space-y-3">
              {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}
            </div>
          ) : decisions.length === 0 ? (
            <div className="p-8 text-center text-sm text-gray-500">
              No decisions yet.
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8" />
                  <TableHead>Time</TableHead>
                  <TableHead>Token</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Confidence</TableHead>
                  <TableHead>Size SOL</TableHead>
                  <TableHead>AI</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {decisions.map((d) => (
                  <>
                    <TableRow
                      key={d.id}
                      className="cursor-pointer"
                      onClick={() => toggle(d.id)}
                    >
                      <TableCell className="w-8 text-gray-600">
                        {expanded.has(d.id)
                          ? <ChevronDown className="h-3.5 w-3.5" />
                          : <ChevronRight className="h-3.5 w-3.5" />}
                      </TableCell>
                      <TableCell className="text-gray-500 text-xs whitespace-nowrap">
                        {timeAgo(d.createdAt)}
                      </TableCell>
                      <TableCell>
                        <span className="font-mono text-xs text-gray-400">
                          {d.tokenMint ? truncate(d.tokenMint) : '—'}
                        </span>
                      </TableCell>
                      <TableCell><ActionBadge action={d.action} /></TableCell>
                      <TableCell className="font-mono">{fmtConfidence(d.confidence)}</TableCell>
                      <TableCell className="font-mono">{fmtSol(d.sizeSol)}</TableCell>
                      <TableCell>
                        <Badge variant={d.inputTokens ? 'info' : 'default'}>
                          {d.inputTokens ? 'claude' : 'rule'}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        {d.approved
                          ? <Badge variant="success">approved</Badge>
                          : <Badge variant="ignore">skipped</Badge>}
                      </TableCell>
                    </TableRow>
                    {expanded.has(d.id) && (
                      <tr key={`${d.id}-expand`}>
                        <td colSpan={8} className="p-0">
                          <ExplainCard d={d} />
                        </td>
                      </tr>
                    )}
                  </>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
