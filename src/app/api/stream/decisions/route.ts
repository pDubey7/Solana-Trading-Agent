import type { NextRequest } from 'next/server';
import { redis } from '@/lib/redis';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const enc = new TextEncoder();
  let subscriber: ReturnType<typeof redis.duplicate> | null = null;
  let pingTimer: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream({
    start(controller) {
      subscriber = redis.duplicate();

      subscriber.subscribe('decisions:live', (err) => {
        if (err) console.error('[sse:decisions] subscribe error:', err.message);
      });

      subscriber.on('message', (_ch: string, msg: string) => {
        try {
          controller.enqueue(enc.encode(`data: ${msg}\n\n`));
        } catch {
          /* controller closed */
        }
      });

      pingTimer = setInterval(() => {
        try {
          controller.enqueue(enc.encode(': ping\n\n'));
        } catch {
          if (pingTimer) clearInterval(pingTimer);
        }
      }, 30_000);

      req.signal.addEventListener('abort', () => {
        if (pingTimer) clearInterval(pingTimer);
        subscriber?.unsubscribe().catch(() => {});
        subscriber?.quit().catch(() => {});
        try { controller.close(); } catch { /* already closed */ }
      });
    },
    cancel() {
      if (pingTimer) clearInterval(pingTimer);
      subscriber?.unsubscribe().catch(() => {});
      subscriber?.quit().catch(() => {});
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
