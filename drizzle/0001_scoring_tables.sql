CREATE TABLE IF NOT EXISTS "wallet_scores" (
	"wallet_address" text PRIMARY KEY NOT NULL,
	"win_rate" numeric(5, 4),
	"avg_pnl_sol" numeric(18, 9),
	"trade_count" integer,
	"avg_position_size_sol" numeric(18, 9),
	"last_active_at" timestamp,
	"risk_tier" text,
	"early_entry_score" numeric(6, 2),
	"consistency_score" numeric(6, 2),
	"sizing_intelligence" numeric(6, 2),
	"exit_quality" numeric(6, 2),
	"alpha_score" numeric(6, 2),
	"computed_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "holder_count_snapshots" (
	"id" serial PRIMARY KEY NOT NULL,
	"token_mint" text NOT NULL,
	"holder_count" integer NOT NULL,
	"recorded_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "holder_snapshots_mint_recorded_idx"
	ON "holder_count_snapshots" ("token_mint", "recorded_at" DESC);
