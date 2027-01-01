CREATE TYPE "play"."win_rule" AS ENUM('winner_stays', 'two_in_a_row', 'three_in_a_row', 'round_robin');--> statement-breakpoint
ALTER TABLE "play"."game_rules" ADD COLUMN "two_minutes" smallint;--> statement-breakpoint
ALTER TABLE "play"."game_rules" ADD COLUMN "two_goal_limit" smallint;--> statement-breakpoint
ALTER TABLE "play"."game_rules" ADD COLUMN "win_rule" "play"."win_rule" DEFAULT 'winner_stays'::"play"."win_rule" NOT NULL;--> statement-breakpoint
ALTER TABLE "scheduling"."session" ADD COLUMN "custom_capacity" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "play"."game_rules" ALTER COLUMN "team_count" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "play"."game_rules" DROP CONSTRAINT "game_rules_range_ck", ADD CONSTRAINT "game_rules_range_ck" CHECK ("minutes" between 1 and 600 and "two_minutes" between 1 and 600 and "two_goal_limit" between 1 and 20 and "goal_limit" between 1 and 20 and "field_count" between 1 and 2);