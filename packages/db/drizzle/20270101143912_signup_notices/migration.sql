CREATE TABLE "comms"."signup_notice" (
	"session_id" uuid,
	"person_id" uuid,
	"kind" text,
	"preference_id" uuid,
	"tg_user_id" bigint NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"poll_id" text NOT NULL,
	"claimed_at" timestamp with time zone,
	"retired" boolean DEFAULT false NOT NULL,
	"refused" boolean DEFAULT false NOT NULL,
	"message_id" bigint,
	"answered_at" timestamp with time zone,
	"automatic_version" text,
	"skipped" boolean DEFAULT false NOT NULL,
	CONSTRAINT "signup_notice_pkey" PRIMARY KEY("session_id","kind","person_id")
);
--> statement-breakpoint
CREATE TABLE "comms"."signup_preference" (
	"id" uuid PRIMARY KEY,
	"community_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"tg_user_id" bigint NOT NULL,
	"enabled_at" timestamp with time zone DEFAULT now() NOT NULL,
	"weekday" smallint NOT NULL,
	CONSTRAINT "signup_preference_weekday_ck" CHECK ("weekday" between -1 and 6)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "signup_notice_prompt_uq" ON "comms"."signup_notice" ("session_id") WHERE "kind" = 'prompt';--> statement-breakpoint
CREATE INDEX "signup_notice_person_idx" ON "comms"."signup_notice" ("person_id");--> statement-breakpoint
CREATE INDEX "signup_notice_preference_idx" ON "comms"."signup_notice" ("preference_id");--> statement-breakpoint
CREATE INDEX "signup_preference_person_idx" ON "comms"."signup_preference" ("person_id");--> statement-breakpoint
CREATE UNIQUE INDEX "signup_preference_slot_uq" ON "comms"."signup_preference" ("community_id","weekday","person_id");--> statement-breakpoint
ALTER TABLE "comms"."signup_notice" ADD CONSTRAINT "signup_notice_session_id_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "scheduling"."session"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "comms"."signup_notice" ADD CONSTRAINT "signup_notice_person_id_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "identity"."person"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "comms"."signup_notice" ADD CONSTRAINT "signup_notice_preference_id_signup_preference_id_fkey" FOREIGN KEY ("preference_id") REFERENCES "comms"."signup_preference"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "comms"."signup_preference" ADD CONSTRAINT "signup_preference_community_id_community_id_fkey" FOREIGN KEY ("community_id") REFERENCES "org"."community"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "comms"."signup_preference" ADD CONSTRAINT "signup_preference_person_id_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "identity"."person"("id") ON DELETE CASCADE;