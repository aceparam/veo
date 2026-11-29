CREATE TABLE "account_event" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"member_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"at" timestamp with time zone NOT NULL,
	CONSTRAINT "account_event_kind_known" CHECK ("account_event"."kind" in ('account_created', 'signed_in', 'suspended', 'restored', 'sessions_ended', 'account_deleted'))
);
--> statement-breakpoint
CREATE TABLE "agreement" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"member_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"version" text NOT NULL,
	"accepted_at" timestamp with time zone NOT NULL,
	CONSTRAINT "agreement_one_of_each_kind" UNIQUE("member_id","kind"),
	CONSTRAINT "agreement_kind_known" CHECK ("agreement"."kind" in ('age_18_or_over', 'email_use', 'terms'))
);
--> statement-breakpoint
CREATE TABLE "closed_account" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"joined_at" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone NOT NULL,
	"age_18_or_over_version" text NOT NULL,
	"age_18_or_over_accepted_at" timestamp with time zone NOT NULL,
	"email_use_version" text NOT NULL,
	"email_use_accepted_at" timestamp with time zone NOT NULL,
	"terms_version" text NOT NULL,
	"terms_accepted_at" timestamp with time zone NOT NULL,
	"purge_after" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "member" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "member_email_unique" UNIQUE("email"),
	CONSTRAINT "member_status_known" CHECK ("member"."status" in ('active', 'suspended')),
	CONSTRAINT "member_email_normalised" CHECK ("member"."email" = lower(btrim("member"."email")))
);
--> statement-breakpoint
CREATE TABLE "invitation" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code_hash" text NOT NULL,
	"label" text,
	"created_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"used_at" timestamp with time zone,
	"used_by_member_id" uuid,
	CONSTRAINT "invitation_code_hash_unique" UNIQUE("code_hash"),
	CONSTRAINT "invitation_label_shape" CHECK ("invitation"."label" ~ '^[a-z0-9-]{1,24}$')
);
--> statement-breakpoint
CREATE TABLE "rate_limit" (
	"key" text PRIMARY KEY NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"count" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"member_id" uuid NOT NULL,
	"secret_hash" text NOT NULL,
	"channel" text NOT NULL,
	"client_platform" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"last_used_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"absolute_expires_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	CONSTRAINT "session_secret_hash_unique" UNIQUE("secret_hash"),
	CONSTRAINT "session_channel_known" CHECK ("session"."channel" in ('cookie', 'bearer')),
	CONSTRAINT "session_client_platform_known" CHECK ("session"."client_platform" in ('android', 'ios', 'web'))
);
--> statement-breakpoint
CREATE TABLE "sign_in_code" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"code_hmac" text NOT NULL,
	"purpose" text NOT NULL,
	"invitation_id" uuid,
	"age_18_or_over_version" text,
	"email_use_version" text,
	"terms_version" text,
	"expires_at" timestamp with time zone NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "sign_in_code_one_per_address_and_purpose" UNIQUE("email","purpose"),
	CONSTRAINT "sign_in_code_purpose_known" CHECK ("sign_in_code"."purpose" in ('sign_in', 'sign_up', 'delete_account')),
	CONSTRAINT "sign_in_code_sign_up_is_complete" CHECK (("sign_in_code"."purpose" = 'sign_up') = ("sign_in_code"."invitation_id" is not null and "sign_in_code"."age_18_or_over_version" is not null and "sign_in_code"."email_use_version" is not null and "sign_in_code"."terms_version" is not null))
);
--> statement-breakpoint
ALTER TABLE "agreement" ADD CONSTRAINT "agreement_member_id_member_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."member"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_used_by_member_id_member_id_fk" FOREIGN KEY ("used_by_member_id") REFERENCES "public"."member"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_member_id_member_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."member"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sign_in_code" ADD CONSTRAINT "sign_in_code_invitation_id_invitation_id_fk" FOREIGN KEY ("invitation_id") REFERENCES "public"."invitation"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "account_event_at" ON "account_event" USING btree ("at");--> statement-breakpoint
CREATE INDEX "closed_account_purge_after" ON "closed_account" USING btree ("purge_after");--> statement-breakpoint
CREATE INDEX "rate_limit_window_start" ON "rate_limit" USING btree ("window_start");--> statement-breakpoint
CREATE INDEX "session_member" ON "session" USING btree ("member_id");