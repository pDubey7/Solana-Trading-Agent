DO $$ BEGIN
 CREATE TYPE "public"."action_type" AS ENUM('buy', 'sell');
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "agent_decisions" (
	"id" serial PRIMARY KEY NOT NULL,
	"trigger_event_id" integer,
	"action" text NOT NULL,
	"size_sol" numeric(18, 9) NOT NULL,
	"confidence" numeric(5, 4) NOT NULL,
	"reasoning_json" jsonb,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "tokens" (
	"mint" text PRIMARY KEY NOT NULL,
	"symbol" text,
	"name" text,
	"decimals" integer,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"metadata_json" jsonb
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "wallet_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"wallet_address" text NOT NULL,
	"signature" text NOT NULL,
	"token_mint" text,
	"action" "action_type" NOT NULL,
	"amount_sol" numeric(18, 9) NOT NULL,
	"amount_token" numeric(30, 9),
	"timestamp" timestamp NOT NULL,
	"raw_json" jsonb,
	CONSTRAINT "wallet_events_signature_unique" UNIQUE("signature")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "wallet_watchlist" (
	"id" serial PRIMARY KEY NOT NULL,
	"address" text NOT NULL,
	"label" text NOT NULL,
	"added_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "wallet_watchlist_address_unique" UNIQUE("address")
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "agent_decisions" ADD CONSTRAINT "agent_decisions_trigger_event_id_wallet_events_id_fk" FOREIGN KEY ("trigger_event_id") REFERENCES "public"."wallet_events"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
