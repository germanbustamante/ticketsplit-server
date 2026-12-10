CREATE TABLE "session_assignments" (
	"session_id" uuid NOT NULL,
	"line_id" text NOT NULL,
	"person_id" text NOT NULL,
	"shares" integer NOT NULL,
	CONSTRAINT "session_assignments_session_id_line_id_person_id_pk" PRIMARY KEY("session_id","line_id","person_id"),
	CONSTRAINT "session_assignments_shares_positive" CHECK ("session_assignments"."shares" > 0)
);
--> statement-breakpoint
CREATE TABLE "session_lines" (
	"session_id" uuid NOT NULL,
	"id" text NOT NULL,
	"position" integer NOT NULL,
	"description" text NOT NULL,
	"quantity" integer NOT NULL,
	"total_cents" integer NOT NULL,
	CONSTRAINT "session_lines_session_id_id_pk" PRIMARY KEY("session_id","id"),
	CONSTRAINT "session_lines_quantity_positive" CHECK ("session_lines"."quantity" > 0),
	CONSTRAINT "session_lines_total_not_negative" CHECK ("session_lines"."total_cents" >= 0)
);
--> statement-breakpoint
CREATE TABLE "session_people" (
	"session_id" uuid NOT NULL,
	"id" text NOT NULL,
	"position" integer NOT NULL,
	"name" text NOT NULL,
	"token_hash" text,
	"joined_at" timestamp with time zone,
	CONSTRAINT "session_people_session_id_id_pk" PRIMARY KEY("session_id","id")
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"host_token_hash" text NOT NULL,
	"title" text NOT NULL,
	"currency" text NOT NULL,
	"tip" jsonb NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "sessions_code_unique" UNIQUE("code")
);
--> statement-breakpoint
ALTER TABLE "session_assignments" ADD CONSTRAINT "session_assignments_session_id_line_id_session_lines_session_id_id_fk" FOREIGN KEY ("session_id","line_id") REFERENCES "public"."session_lines"("session_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_assignments" ADD CONSTRAINT "session_assignments_session_id_person_id_session_people_session_id_id_fk" FOREIGN KEY ("session_id","person_id") REFERENCES "public"."session_people"("session_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_lines" ADD CONSTRAINT "session_lines_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_people" ADD CONSTRAINT "session_people_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "session_people_token_hash_idx" ON "session_people" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "sessions_expires_at_idx" ON "sessions" USING btree ("expires_at");