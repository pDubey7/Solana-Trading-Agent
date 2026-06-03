import type { Metadata } from 'next';
import './globals.css';
import { Nav } from '@/components/Nav';

export const metadata: Metadata = {
  title: 'STA — Solana Trading Agent',
  description: 'Devnet paper trading signal dashboard',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-gray-950">
        <Nav />
        {/* Paper trading warning banner */}
        <div className="flex items-center justify-center gap-2 border-b border-yellow-900/50 bg-yellow-950/30 py-1.5 text-xs text-yellow-400">
          <span>⚠️</span>
          <span className="font-medium">Paper Trading Mode — All trades simulated on Devnet. No real funds at risk.</span>
        </div>
        <main className="mx-auto max-w-7xl px-4 py-6">{children}</main>
      </body>
    </html>
  );
}
