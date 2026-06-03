import {
  pgTable,
  pgEnum,
  serial,
  text,
  timestamp,
  numeric,
  integer,
  jsonb,
  boolean,
} from 'drizzle-orm/pg-core';

export const actionEnum = pgEnum('action_type', ['buy', 'sell']);

export const walletWatchlist = pgTable('wallet_watchlist', {
  id: serial('id').primaryKey(),
  address: text('address').notNull().unique(),
  label: text('label').notNull(),
  addedAt: timestamp('added_at').defaultNow().notNull(),
});

export const walletEvents = pgTable('wallet_events', {
  id: serial('id').primaryKey(),
  walletAddress: text('wallet_address').notNull(),
  signature: text('signature').notNull().unique(),
  tokenMint: text('token_mint'),
  action: actionEnum('action').notNull(),
  amountSol: numeric('amount_sol', { precision: 18, scale: 9 }).notNull(),
  amountToken: numeric('amount_token', { precision: 30, scale: 9 }),
  timestamp: timestamp('timestamp').notNull(),
  rawJson: jsonb('raw_json'),
});

export const tokens = pgTable('tokens', {
  mint: text('mint').primaryKey(),
  symbol: text('symbol'),
  name: text('name'),
  decimals: integer('decimals'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  metadataJson: jsonb('metadata_json'),
});

export const agentDecisions = pgTable('agent_decisions', {
  id: serial('id').primaryKey(),
  triggerEventId: integer('trigger_event_id').references(() => walletEvents.id),
  walletAddress: text('wallet_address'),
  tokenMint: text('token_mint'),
  action: text('action').notNull(),
  sizeSol: numeric('size_sol', { precision: 18, scale: 9 }).notNull(),
  confidence: numeric('confidence', { precision: 5, scale: 4 }).notNull(),
  reasoningJson: jsonb('reasoning_json'),
  inputTokens: integer('input_tokens').default(0),
  outputTokens: integer('output_tokens').default(0),
  approved: boolean('approved').default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const openPositions = pgTable('open_positions', {
  id: serial('id').primaryKey(),
  walletAddress: text('wallet_address').notNull(),
  tokenMint: text('token_mint').notNull(),
  entryEventId: integer('entry_event_id'),
  entryDecisionId: integer('entry_decision_id'),
  entrySizeSol: numeric('entry_size_sol', { precision: 18, scale: 9 }).notNull(),
  entryPriceUsd: numeric('entry_price_usd', { precision: 18, scale: 6 }),
  enteredAt: timestamp('entered_at').defaultNow().notNull(),
  isOpen: boolean('is_open').default(true).notNull(),
});

export const paperTrades = pgTable('paper_trades', {
  id: serial('id').primaryKey(),
  decisionId: integer('decision_id'),
  walletAddress: text('wallet_address').notNull(),
  tokenMint: text('token_mint').notNull(),
  action: text('action').notNull(),
  sizeSol: numeric('size_sol', { precision: 18, scale: 9 }).notNull(),
  entryPriceUsd: numeric('entry_price_usd', { precision: 18, scale: 6 }),
  exitPriceUsd: numeric('exit_price_usd', { precision: 18, scale: 6 }),
  pnlSol: numeric('pnl_sol', { precision: 18, scale: 9 }),
  pnlUsd: numeric('pnl_usd', { precision: 18, scale: 6 }),
  status: text('status').default('open').notNull(),
  openedAt: timestamp('opened_at').defaultNow().notNull(),
  closedAt: timestamp('closed_at'),
});

export const walletScores = pgTable('wallet_scores', {
  walletAddress: text('wallet_address').primaryKey(),
  winRate: numeric('win_rate', { precision: 5, scale: 4 }),
  avgPnlSol: numeric('avg_pnl_sol', { precision: 18, scale: 9 }),
  tradeCount: integer('trade_count'),
  avgPositionSizeSol: numeric('avg_position_size_sol', { precision: 18, scale: 9 }),
  lastActiveAt: timestamp('last_active_at'),
  riskTier: text('risk_tier'),
  earlyEntryScore: numeric('early_entry_score', { precision: 6, scale: 2 }),
  consistencyScore: numeric('consistency_score', { precision: 6, scale: 2 }),
  sizingIntelligence: numeric('sizing_intelligence', { precision: 6, scale: 2 }),
  exitQuality: numeric('exit_quality', { precision: 6, scale: 2 }),
  alphaScore: numeric('alpha_score', { precision: 6, scale: 2 }),
  computedAt: timestamp('computed_at').defaultNow().notNull(),
});

export const holderCountSnapshots = pgTable('holder_count_snapshots', {
  id: serial('id').primaryKey(),
  tokenMint: text('token_mint').notNull(),
  holderCount: integer('holder_count').notNull(),
  recordedAt: timestamp('recorded_at').defaultNow().notNull(),
});

export const backtestResults = pgTable('backtest_results', {
  id: serial('id').primaryKey(),
  walletAddress: text('wallet_address').notNull(),
  startDate: timestamp('start_date').notNull(),
  endDate: timestamp('end_date').notNull(),
  totalTrades: integer('total_trades').default(0),
  winRate: numeric('win_rate', { precision: 5, scale: 4 }),
  totalPnlSol: numeric('total_pnl_sol', { precision: 18, scale: 9 }),
  totalPnlUsd: numeric('total_pnl_usd', { precision: 18, scale: 6 }),
  sharpeRatio: numeric('sharpe_ratio', { precision: 10, scale: 6 }),
  maxDrawdownPct: numeric('max_drawdown_pct', { precision: 10, scale: 4 }),
  agentPnl: numeric('agent_pnl', { precision: 18, scale: 9 }),
  walletPnl: numeric('wallet_pnl', { precision: 18, scale: 9 }),
  outperformancePct: numeric('outperformance_pct', { precision: 10, scale: 4 }),
  tradeLog: jsonb('trade_log'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export type WalletWatchlist = typeof walletWatchlist.$inferSelect;
export type WalletEvent = typeof walletEvents.$inferSelect;
export type Token = typeof tokens.$inferSelect;
export type AgentDecision = typeof agentDecisions.$inferSelect;
export type WalletScore = typeof walletScores.$inferSelect;
export type HolderCountSnapshot = typeof holderCountSnapshots.$inferSelect;
export type OpenPosition = typeof openPositions.$inferSelect;
export type PaperTrade = typeof paperTrades.$inferSelect;
export type BacktestResult = typeof backtestResults.$inferSelect;
