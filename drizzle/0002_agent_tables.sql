ALTER TABLE "agent_decisions"
  ADD COLUMN IF NOT EXISTS "wallet_address" text,
  ADD COLUMN IF NOT EXISTS "token_mint" text,
  ADD COLUMN IF NOT EXISTS "input_tokens" integer DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "output_tokens" integer DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "approved" boolean DEFAULT false;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "open_positions" (
	"id" serial PRIMARY KEY NOT NULL,
	"wallet_address" text NOT NULL,
	"token_mint" text NOT NULL,
	"entry_event_id" integer,
	"entry_decision_id" integer,
	"entry_size_sol" numeric(18, 9) NOT NULL,
	"entered_at" timestamp DEFAULT now() NOT NULL,
	"is_open" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "paper_trades" (
	"id" serial PRIMARY KEY NOT NULL,
	"decision_id" integer,
	"wallet_address" text NOT NULL,
	"token_mint" text NOT NULL,
	"action" text NOT NULL,
	"size_sol" numeric(18, 9) NOT NULL,
	"pnl_sol" numeric(18, 9),
	"opened_at" timestamp DEFAULT now() NOT NULL,
	"closed_at" timestamp
);
