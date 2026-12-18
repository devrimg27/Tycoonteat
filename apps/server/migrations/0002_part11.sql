CREATE TABLE "rivals" (
	"id" text PRIMARY KEY NOT NULL,
	"cash" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stock_companies" (
	"symbol" text PRIMARY KEY NOT NULL,
	"book" bigint NOT NULL,
	"price" bigint NOT NULL,
	"last_move_bp" integer DEFAULT 0 NOT NULL,
	"tick" bigint NOT NULL,
	"earnings_from_ms" bigint NOT NULL,
	"quarter" integer NOT NULL,
	"payout_bp" integer NOT NULL,
	"controller_id" uuid,
	"last_profit" bigint DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stock_dividends" (
	"account_id" uuid NOT NULL,
	"symbol" text NOT NULL,
	"quarter" integer NOT NULL,
	"amount" bigint NOT NULL,
	"paid" boolean DEFAULT false NOT NULL,
	CONSTRAINT "stock_dividends_account_id_symbol_quarter_pk" PRIMARY KEY("account_id","symbol","quarter")
);
--> statement-breakpoint
CREATE TABLE "stock_positions" (
	"holder_kind" text NOT NULL,
	"holder_id" text NOT NULL,
	"symbol" text NOT NULL,
	"shares" bigint NOT NULL,
	CONSTRAINT "stock_positions_holder_kind_holder_id_symbol_pk" PRIMARY KEY("holder_kind","holder_id","symbol")
);
--> statement-breakpoint
CREATE TABLE "stock_prices" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"symbol" text NOT NULL,
	"at_ms" bigint NOT NULL,
	"price" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stock_trades" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"holder_kind" text NOT NULL,
	"holder_id" text NOT NULL,
	"symbol" text NOT NULL,
	"quantity" bigint NOT NULL,
	"total" bigint NOT NULL,
	"price_before" bigint NOT NULL,
	"price_after" bigint NOT NULL,
	"at_ms" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tender_bids" (
	"tender_id" integer NOT NULL,
	"bidder_kind" text NOT NULL,
	"bidder_id" text NOT NULL,
	"amount" bigint NOT NULL,
	"seq" bigserial NOT NULL,
	"at_ms" bigint NOT NULL,
	CONSTRAINT "tender_bids_tender_id_bidder_kind_bidder_id_pk" PRIMARY KEY("tender_id","bidder_kind","bidder_id")
);
--> statement-breakpoint
CREATE TABLE "tenders" (
	"id" integer PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"district_id" text NOT NULL,
	"m2" integer NOT NULL,
	"duration_days" integer NOT NULL,
	"estimate" bigint NOT NULL,
	"ceiling" bigint NOT NULL,
	"floor" bigint NOT NULL,
	"opens_at_ms" bigint NOT NULL,
	"closes_at_ms" bigint NOT NULL,
	"status" text NOT NULL,
	"winner_kind" text,
	"winner_id" text,
	"winning_bid" bigint
);
--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN "slot" text DEFAULT 'main' NOT NULL;--> statement-breakpoint
ALTER TABLE "games" DROP CONSTRAINT "games_pkey";--> statement-breakpoint
ALTER TABLE "games" ADD CONSTRAINT "games_account_id_slot_pk" PRIMARY KEY("account_id","slot");--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN "company_name" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN "net_worth" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN "ends_at_real_ms" bigint;--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN "net_worth_usd_cents" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "stock_companies" ADD CONSTRAINT "stock_companies_controller_id_accounts_id_fk" FOREIGN KEY ("controller_id") REFERENCES "public"."accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_dividends" ADD CONSTRAINT "stock_dividends_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tender_bids" ADD CONSTRAINT "tender_bids_tender_id_tenders_id_fk" FOREIGN KEY ("tender_id") REFERENCES "public"."tenders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "stock_dividends_unpaid_idx" ON "stock_dividends" USING btree ("paid");--> statement-breakpoint
CREATE INDEX "stock_positions_symbol_idx" ON "stock_positions" USING btree ("symbol");--> statement-breakpoint
CREATE INDEX "stock_prices_symbol_at_idx" ON "stock_prices" USING btree ("symbol","at_ms");--> statement-breakpoint
CREATE INDEX "stock_trades_at_idx" ON "stock_trades" USING btree ("at_ms");--> statement-breakpoint
CREATE INDEX "tenders_status_idx" ON "tenders" USING btree ("status","closes_at_ms");--> statement-breakpoint
CREATE INDEX "games_slot_worth_idx" ON "games" USING btree ("slot","net_worth");