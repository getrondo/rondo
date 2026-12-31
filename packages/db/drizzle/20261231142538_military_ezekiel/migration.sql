CREATE TYPE "play"."game_post_kind" AS ENUM('record', 'list');--> statement-breakpoint
ALTER TABLE "play"."game_post" ADD COLUMN "kind" "play"."game_post_kind" DEFAULT 'record'::"play"."game_post_kind";--> statement-breakpoint
ALTER TABLE "play"."game_post" ADD COLUMN "editing_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "play"."game_post" ADD COLUMN "next_edit_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "play"."game_post" ADD COLUMN "refresh_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "play"."game_post" DROP CONSTRAINT "game_post_pkey";--> statement-breakpoint
ALTER TABLE "play"."game_post" ADD PRIMARY KEY ("session_id","kind");