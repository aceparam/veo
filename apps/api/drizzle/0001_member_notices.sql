CREATE TABLE "member_notice" (
	"notice" text NOT NULL,
	"member_id" uuid NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"attempted_at" timestamp with time zone,
	"sent_at" timestamp with time zone,
	CONSTRAINT "member_notice_pkey" PRIMARY KEY("notice","member_id"),
	CONSTRAINT "member_notice_name_short" CHECK (length("member_notice"."notice") between 1 and 200)
);
--> statement-breakpoint
ALTER TABLE "member_notice" ADD CONSTRAINT "member_notice_member_id_member_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."member"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "member_notice_started_at" ON "member_notice" USING btree ("started_at");