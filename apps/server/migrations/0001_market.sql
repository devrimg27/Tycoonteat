CREATE TABLE "market_assets" (
	"asset" text PRIMARY KEY NOT NULL,
	"price" bigint NOT NULL,
	"tick" bigint NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "market_news" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"at_ms" bigint NOT NULL,
	"kind" text NOT NULL,
	"asset" text NOT NULL,
	"side" text NOT NULL,
	"usd_cents" bigint NOT NULL,
	"move_bp" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "market_prices" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"asset" text NOT NULL,
	"at_ms" bigint NOT NULL,
	"price" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "market_trades" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"asset" text NOT NULL,
	"quantity" bigint NOT NULL,
	"total" bigint NOT NULL,
	"price_before" bigint NOT NULL,
	"price_after" bigint NOT NULL,
	"depth" bigint NOT NULL,
	"idempotency_key" text NOT NULL,
	"at_ms" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "market_trades" ADD CONSTRAINT "market_trades_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "market_news_at_idx" ON "market_news" USING btree ("at_ms");--> statement-breakpoint
CREATE INDEX "market_prices_asset_at_idx" ON "market_prices" USING btree ("asset","at_ms");--> statement-breakpoint
CREATE INDEX "market_trades_at_idx" ON "market_trades" USING btree ("at_ms");--> statement-breakpoint
CREATE INDEX "market_trades_account_idx" ON "market_trades" USING btree ("account_id");