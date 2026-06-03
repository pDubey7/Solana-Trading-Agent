'use client';

import {
  ResponsiveContainer,
  AreaChart,
  Area,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from 'recharts';

interface PnlPoint {
  label: string;
  pnl: number;
}

interface ComparePnlPoint {
  label: string;
  agent: number;
  wallet: number;
}

const tooltipStyle = {
  contentStyle: {
    background: '#111827',
    border: '1px solid #1f2937',
    borderRadius: '6px',
    fontSize: '12px',
    color: '#e5e7eb',
  },
};

export function PnlLineChart({ data }: { data: PnlPoint[] }) {
  const positive = (data.at(-1)?.pnl ?? 0) >= 0;
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={data} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#1f2937" />
        <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#6b7280' }} tickLine={false} axisLine={false} />
        <YAxis tick={{ fontSize: 10, fill: '#6b7280' }} tickLine={false} axisLine={false} tickFormatter={(v) => v.toFixed(3)} />
        <Tooltip {...tooltipStyle} formatter={(v) => [`${Number(v).toFixed(4)} SOL`, 'PnL']} />
        <Line
          type="monotone"
          dataKey="pnl"
          stroke={positive ? '#34d399' : '#f87171'}
          strokeWidth={2}
          dot={false}
          activeDot={{ r: 3 }}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}

export function PnlAreaChart({ data }: { data: PnlPoint[] }) {
  const positive = (data.at(-1)?.pnl ?? 0) >= 0;
  const color = positive ? '#34d399' : '#f87171';
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={data} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
        <defs>
          <linearGradient id="pnlGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor={color} stopOpacity={0.25} />
            <stop offset="95%" stopColor={color} stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="#1f2937" />
        <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#6b7280' }} tickLine={false} axisLine={false} />
        <YAxis tick={{ fontSize: 10, fill: '#6b7280' }} tickLine={false} axisLine={false} tickFormatter={(v) => v.toFixed(3)} />
        <Tooltip {...tooltipStyle} formatter={(v) => [`${Number(v).toFixed(4)} SOL`, 'PnL']} />
        <Area type="monotone" dataKey="pnl" stroke={color} strokeWidth={2} fill="url(#pnlGrad)" dot={false} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function CompareAreaChart({ data }: { data: ComparePnlPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={data} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
        <defs>
          <linearGradient id="agentGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="#818cf8" stopOpacity={0.3} />
            <stop offset="95%" stopColor="#818cf8" stopOpacity={0} />
          </linearGradient>
          <linearGradient id="walletGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="#fb923c" stopOpacity={0.2} />
            <stop offset="95%" stopColor="#fb923c" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="#1f2937" />
        <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#6b7280' }} tickLine={false} axisLine={false} />
        <YAxis tick={{ fontSize: 10, fill: '#6b7280' }} tickLine={false} axisLine={false} tickFormatter={(v) => v.toFixed(3)} />
        <Tooltip {...tooltipStyle} formatter={(v, name) => [`${Number(v).toFixed(4)} SOL`, String(name)]} />
        <Legend wrapperStyle={{ fontSize: 11, color: '#9ca3af' }} />
        <Area type="monotone" dataKey="agent" name="Agent" stroke="#818cf8" strokeWidth={2} fill="url(#agentGrad)" dot={false} />
        <Area type="monotone" dataKey="wallet" name="Wallet" stroke="#fb923c" strokeWidth={2} fill="url(#walletGrad)" dot={false} />
      </AreaChart>
    </ResponsiveContainer>
  );
}
