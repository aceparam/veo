-- cannot-be-undone: the agreement kinds are widened to take the profile agreement (add-member-profiles, decision 5). The previous API reads only the three sign-up kinds and ignores the fourth, so it still works against this database; but putting the old check back fails once any member has agreed to show a profile, and going back past this migration needs those rows, the profile, profile_hold and removed_profile tables deleted first, or a restored backup.
CREATE TABLE "profile" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"member_id" uuid NOT NULL,
	"display_name" text NOT NULL,
	"former_employer" text,
	"role" text,
	"year_left" integer,
	"hidden_at" timestamp with time zone,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "profile_one_per_member" UNIQUE("member_id"),
	CONSTRAINT "profile_display_name_size" CHECK (octet_length("profile"."display_name") between 1 and 960),
	CONSTRAINT "profile_former_employer_size" CHECK (octet_length("profile"."former_employer") between 1 and 1280),
	CONSTRAINT "profile_role_size" CHECK (octet_length("profile"."role") between 1 and 1280),
	CONSTRAINT "profile_year_left_known" CHECK ("profile"."year_left" >= 1960)
);
--> statement-breakpoint
CREATE TABLE "removed_profile" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"display_name" text NOT NULL,
	"former_employer" text,
	"role" text,
	"year_left" integer,
	"reason" text NOT NULL,
	"removed_at" timestamp with time zone NOT NULL,
	"purge_after" timestamp with time zone NOT NULL,
	CONSTRAINT "removed_profile_reason_known" CHECK ("reason" in ('about_someone_else', 'presents_as_someone_else', 'false_or_misleading', 'accuses_or_insults', 'contact_details_link_or_another_person', 'former_employer_agreement', 'abusive_threatening_or_unlawful', 'prohibited_content', 'court_or_authority_order'))
);
--> statement-breakpoint
ALTER TABLE "agreement" DROP CONSTRAINT "agreement_kind_known";--> statement-breakpoint
ALTER TABLE "profile" ADD CONSTRAINT "profile_member_id_member_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."member"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "profile_list_order" ON "profile" USING btree (lower("display_name"),"id");--> statement-breakpoint
CREATE INDEX "removed_profile_purge_after" ON "removed_profile" USING btree ("purge_after");--> statement-breakpoint
ALTER TABLE "agreement" ADD CONSTRAINT "agreement_kind_known" CHECK ("agreement"."kind" in ('age_18_or_over', 'email_use', 'terms', 'profile_shown_to_members'));--> statement-breakpoint
CREATE TABLE "profile_hold" (
	"member_id" uuid PRIMARY KEY NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "profile_hold_reason_known" CHECK ("reason" in ('under_review', 'about_someone_else', 'presents_as_someone_else', 'false_or_misleading', 'accuses_or_insults', 'contact_details_link_or_another_person', 'former_employer_agreement', 'abusive_threatening_or_unlawful', 'prohibited_content', 'court_or_authority_order'))
);
--> statement-breakpoint
ALTER TABLE "profile_hold" ADD CONSTRAINT "profile_hold_member_id_member_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."member"("id") ON DELETE cascade ON UPDATE no action;