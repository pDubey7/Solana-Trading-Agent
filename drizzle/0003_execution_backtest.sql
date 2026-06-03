ALTER TABLE "paper_trades"
  ADD COLUMN IF NOT EXISTS "entry_price_usd" numeric(18, 6),
  ADD COLUMN IF NOT EXISTS "exit_price_usd" numeric(18, 6),
  ADD COLUMN IF NOT EXISTS "pnl_usd" numeric(18, 6),
  ADD COLUMN IF NOT EXISTS "status" text DEFAULT 'open' NOT NULL;
--> statement-breakpoint
ALTER TABLE "open_positions"
  ADD COLUMN IF NOT EXISTS "entry_price_usd" numeric(18, 6);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "backtest_results" (
  "id" serial PRIMARY KEY NOT NULL,
  "wallet_address" text NOT NULL,
  "start_date" timestamp NOT NULL,
  "end_date" timestamp NOT NULL,
  "total_trades" integer DEFAULT 0,
  "win_rate" numeric(5, 4),
  "total_pnl_sol" numeric(18, 9),
  "total_pnl_usd" numeric(18, 6),
  "sharpe_ratio" numeric(10, 6),
  "max_drawdown_pct" numeric(10, 4),
  "agent_pnl" numeric(18, 9),
  "wallet_pnl" numeric(18, 9),
  "outperformance_pct" numeric(10, 4),
  "trade_log" jsonb,
  "created_at" timestamp DEFAULT now() NOT NULL
);
