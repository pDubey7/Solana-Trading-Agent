import Anthropic from '@anthropic-ai/sdk';
import { redis } from './redis';

// User requested claude-haiku-3-5; that model retired 2026-02-19 — using claude-haiku-4-5.
export const HAIKU_MODEL = 'claude-haiku-4-5';
const DAILY_LIMIT = 200;

declare global {
  // eslint-disable-next-line no-var
  var anthropicClient: Anthropic | undefined;
}

export function getAnthropicClient(): Anthropic {
  if (!global.anthropicClient) {
    global.anthropicClient = new Anthropic({
      apiKey: process.env.ANTHROPIC_API_KEY,
    });
  }
  return global.anthropicClient;
}

export function getDailyKey(): string {
  return `ai:calls:${new Date().toISOString().slice(0, 10)}`;
}

function getNextMidnightUnix(): number {
  const midnight = new Date();
  midnight.setUTCHours(24, 0, 0, 0);
  return Math.floor(midnight.getTime() / 1000);
}

export interface ClaudeCallResult {
  text: string;
  inputTokens: number;
  outputTokens: number;
}

export async function callClaude(
  systemPrompt: string,
  userMessage: string,
  maxTokens = 512,
): Promise<ClaudeCallResult | null> {
  const key = getDailyKey();

  // Cost guard — block if daily limit reached
  try {
    const count = parseInt((await redis.get(key)) ?? '0', 10);
    if (count >= DAILY_LIMIT) {
      console.warn('[aiClient] daily_limit_reached — skipping Claude call');
      return null;
    }
  } catch {
    // Redis unavailable — fail open so trading isn't blocked
  }

  const client = getAnthropicClient();

  const response = await client.messages.create({
    model: HAIKU_MODEL,
    max_tokens: maxTokens,
    // cache_control marks the system prompt for Anthropic prompt caching.
    // Minimum cacheable prefix on Haiku 4.5 is 4096 tokens; these short
    // prompts won't cache today but the marker is correct for future growth.
    system: [{ type: 'text', text: systemPrompt, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: userMessage }],
  });

  // Increment daily counter; auto-expire at next midnight UTC
  try {
    const newCount = await redis.incr(key);
    if (newCount === 1) await redis.expireat(key, getNextMidnightUnix());
  } catch {
    // Non-fatal
  }

  const textBlock = response.content.find(
    (b): b is Anthropic.Messages.TextBlock => b.type === 'text',
  );
  return {
    text: textBlock?.text ?? '',
    inputTokens: response.usage.input_tokens,
    outputTokens: response.usage.output_tokens,
  };
}

export function parseJsonResponse<T>(raw: string): T {
  const stripped = raw
    .replace(/^```(?:json)?\s*/m, '')
    .replace(/\s*```\s*$/m, '')
    .trim();
  return JSON.parse(stripped) as T;
}
