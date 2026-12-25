CREATE TABLE "admin_log" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"at_ms" bigint NOT NULL,
	"admin" text NOT NULL,
	"action" text NOT NULL,
	"account_id" uuid,
	"company_name" text,
	"detail" text NOT NULL,
	"reason" text,
	"request_id" text,
	CONSTRAINT "admin_log_request_id_unique" UNIQUE("request_id")
);
--> statement-breakpoint
CREATE TABLE "announcements" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"text" text NOT NULL,
	"starts_at_ms" bigint NOT NULL,
	"ends_at_ms" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "gift_claims" (
	"gift_id" bigint NOT NULL,
	"account_id" uuid NOT NULL,
	"at_ms" bigint NOT NULL,
	CONSTRAINT "gift_claims_gift_id_account_id_pk" PRIMARY KEY("gift_id","account_id")
);
--> statement-breakpoint
CREATE TABLE "gifts" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"gold" integer NOT NULL,
	"cash_rewards" integer NOT NULL,
	"starts_at_ms" bigint NOT NULL,
	"ends_at_ms" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "server_settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "last_seen_at_ms" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
UPDATE "accounts" SET "last_seen_at_ms" = "games"."saved_at_real_ms" FROM "games" WHERE "games"."account_id" = "accounts"."id" AND "games"."slot" = 'main';--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "banned_until_ms" bigint;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "ban_reason" text;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "hidden" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "gift_claims" ADD CONSTRAINT "gift_claims_gift_id_gifts_id_fk" FOREIGN KEY ("gift_id") REFERENCES "public"."gifts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_claims" ADD CONSTRAINT "gift_claims_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "admin_log_account_idx" ON "admin_log" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "accounts_last_seen_idx" ON "accounts" USING btree ("last_seen_at_ms");--> statement-breakpoint
CREATE FUNCTION "admin_log_keep"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'admin_log rows cannot be changed or deleted';
END;
$$;--> statement-breakpoint
CREATE TRIGGER "admin_log_keep" BEFORE UPDATE OR DELETE ON "admin_log" FOR EACH ROW EXECUTE FUNCTION "admin_log_keep"();
