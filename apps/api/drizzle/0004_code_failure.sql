CREATE TABLE "code_failure" (
	"key" text PRIMARY KEY NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"failures" integer NOT NULL,
	"next_try_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX "code_failure_started_at" ON "code_failure" USING btree ("started_at");