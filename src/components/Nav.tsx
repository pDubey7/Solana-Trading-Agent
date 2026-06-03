'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Activity, BarChart2, FileText, Wallet, Settings, Zap } from 'lucide-react';

const NAV_ITEMS = [
  { href: '/dashboard', label: 'Dashboard', icon: Activity },
  { href: '/wallets', label: 'Wallets', icon: Wallet },
  { href: '/decisions', label: 'Decisions', icon: FileText },
  { href: '/backtest', label: 'Backtest', icon: BarChart2 },
  { href: '/settings', label: 'Settings', icon: Settings },
] as const;

export function Nav() {
  const pathname = usePathname();

  return (
    <nav className="sticky top-0 z-50 flex h-14 items-center border-b border-gray-800 bg-gray-950/95 backdrop-blur px-4 gap-6">
      {/* Logo */}
      <Link href="/dashboard" className="flex items-center gap-2 mr-2 shrink-0">
        <Zap className="h-5 w-5 text-indigo-400" />
        <span className="text-base font-bold tracking-tight text-gray-100">STA</span>
      </Link>

      {/* Nav links */}
      <div className="flex items-center gap-1 flex-1">
        {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
          const active = pathname === href || pathname.startsWith(href + '/');
          return (
            <Link
              key={href}
              href={href}
              className={cn(
                'flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors',
                active
                  ? 'bg-gray-800 text-gray-100'
                  : 'text-gray-500 hover:text-gray-200 hover:bg-gray-900',
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </Link>
          );
        })}
      </div>

      {/* Network badge */}
      <div className="flex items-center gap-2 shrink-0">
        <Badge variant="devnet" className="text-xs px-2 py-0.5">
          DEVNET
        </Badge>
        <Badge variant="default" className="text-xs px-2 py-0.5 text-gray-400">
          Paper Trading
        </Badge>
      </div>
    </nav>
  );
}
