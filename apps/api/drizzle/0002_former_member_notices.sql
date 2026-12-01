CREATE TABLE "former_member_notice" (
	"notice" text NOT NULL,
	"closed_account_id" uuid NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"attempted_at" timestamp with time zone,
	"sent_at" timestamp with time zone,
	CONSTRAINT "former_member_notice_pkey" PRIMARY KEY("notice","closed_account_id"),
	CONSTRAINT "former_member_notice_name_short" CHECK (length("former_member_notice"."notice") between 1 and 200)
);
--> statement-breakpoint
ALTER TABLE "former_member_notice" ADD CONSTRAINT "former_member_notice_closed_account_id_closed_account_id_fk" FOREIGN KEY ("closed_account_id") REFERENCES "public"."closed_account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "former_member_notice_started_at" ON "former_member_notice" USING btree ("started_at");