CREATE TYPE "play"."draw_rule" AS ENUM('players_decide', 'until_loss', 'second_draw_leaves', 'longest_leaves', 'penalties', 'both_leave');--> statement-breakpoint
CREATE TABLE "play"."game_entry" (
	"id" uuid PRIMARY KEY,
	"sequence" bigint GENERATED ALWAYS AS IDENTITY (sequence name "play"."game_entry_sequence_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"session_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"is_admin" boolean NOT NULL,
	"body" jsonb NOT NULL,
	"happened_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "play"."game_post" (
	"session_id" uuid PRIMARY KEY,
	"chat_id" bigint,
	"topic_id" bigint,
	"message_id" bigint,
	"status" "play"."lineup_delivery_status",
	"shown" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "play"."game_rules" (
	"session_id" uuid PRIMARY KEY,
	"community_id" uuid NOT NULL,
	"team_count" smallint NOT NULL,
	"field_count" smallint NOT NULL,
	"minutes" smallint NOT NULL,
	"goal_limit" smallint,
	"draw_rule" "play"."draw_rule" NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "game_rules_range_ck" CHECK ("minutes" between 1 and 90 and "goal_limit" between 1 and 20 and "field_count" between 1 and 2)
);
--> statement-breakpoint
CREATE INDEX "game_entry_session_idx" ON "play"."game_entry" ("session_id","sequence");--> statement-breakpoint
CREATE INDEX "game_rules_like_idx" ON "play"."game_rules" ("community_id","team_count","field_count","updated_at");--> statement-breakpoint
ALTER TABLE "play"."game_entry" ADD CONSTRAINT "game_entry_session_id_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "scheduling"."session"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "play"."game_entry" ADD CONSTRAINT "game_entry_person_id_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "identity"."person"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "play"."game_post" ADD CONSTRAINT "game_post_session_id_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "scheduling"."session"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "play"."game_rules" ADD CONSTRAINT "game_rules_session_id_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "scheduling"."session"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "play"."game_rules" ADD CONSTRAINT "game_rules_community_id_community_id_fkey" FOREIGN KEY ("community_id") REFERENCES "org"."community"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "play"."game_rules" ADD CONSTRAINT "game_rules_updated_by_person_id_fkey" FOREIGN KEY ("updated_by") REFERENCES "identity"."person"("id") ON DELETE SET NULL;