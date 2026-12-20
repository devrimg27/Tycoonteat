CREATE TABLE "consortia" (
	"code" text PRIMARY KEY NOT NULL,
	"tender_id" integer NOT NULL,
	"leader_id" uuid NOT NULL,
	"status" text NOT NULL,
	"created_at_ms" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "consortium_members" (
	"code" text NOT NULL,
	"account_id" uuid NOT NULL,
	"tender_id" integer NOT NULL,
	"share_bp" integer NOT NULL,
	"joined_at_ms" bigint NOT NULL,
	CONSTRAINT "consortium_members_code_account_id_pk" PRIMARY KEY("code","account_id")
);
--> statement-breakpoint
ALTER TABLE "tender_bids" ADD COLUMN "targets" text;--> statement-breakpoint
ALTER TABLE "tenders" ADD COLUMN "mega" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "consortia" ADD CONSTRAINT "consortia_tender_id_tenders_id_fk" FOREIGN KEY ("tender_id") REFERENCES "public"."tenders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consortia" ADD CONSTRAINT "consortia_leader_id_accounts_id_fk" FOREIGN KEY ("leader_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consortium_members" ADD CONSTRAINT "consortium_members_code_consortia_code_fk" FOREIGN KEY ("code") REFERENCES "public"."consortia"("code") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consortium_members" ADD CONSTRAINT "consortium_members_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "consortia_tender_idx" ON "consortia" USING btree ("tender_id");--> statement-breakpoint
CREATE UNIQUE INDEX "consortium_members_tender_idx" ON "consortium_members" USING btree ("tender_id","account_id");