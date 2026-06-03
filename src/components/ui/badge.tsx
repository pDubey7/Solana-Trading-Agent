import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center rounded px-2 py-0.5 text-xs font-medium border',
  {
    variants: {
      variant: {
        default: 'bg-gray-800 text-gray-300 border-gray-700',
        buy: 'bg-green-900/40 text-green-400 border-green-800',
        sell: 'bg-red-900/40 text-red-400 border-red-800',
        ignore: 'bg-gray-800/60 text-gray-500 border-gray-700',
        devnet: 'bg-yellow-900/40 text-yellow-400 border-yellow-800',
        success: 'bg-green-900/40 text-green-400 border-green-800',
        danger: 'bg-red-900/40 text-red-400 border-red-800',
        warning: 'bg-yellow-900/40 text-yellow-400 border-yellow-800',
        info: 'bg-indigo-900/40 text-indigo-400 border-indigo-800',
        low: 'bg-green-900/30 text-green-400 border-green-900',
        medium: 'bg-yellow-900/30 text-yellow-400 border-yellow-900',
        high: 'bg-red-900/30 text-red-400 border-red-900',
        unknown: 'bg-gray-800 text-gray-500 border-gray-700',
      },
    },
    defaultVariants: { variant: 'default' },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export function ActionBadge({ action }: { action: string }) {
  const v =
    action === 'BUY' || action === 'buy'
      ? 'buy'
      : action === 'SELL' || action === 'sell'
        ? 'sell'
        : 'ignore';
  return <Badge variant={v}>{action}</Badge>;
}

export function RiskBadge({ tier }: { tier: string | null | undefined }) {
  const v = tier === 'low' ? 'low' : tier === 'medium' ? 'medium' : tier === 'high' ? 'high' : 'unknown';
  return <Badge variant={v}>{tier ?? 'unknown'}</Badge>;
}
