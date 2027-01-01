ALTER TABLE "play"."game_post" ADD COLUMN "memory" text;--> statement-breakpoint
ALTER TABLE "play"."game_post" ADD COLUMN "memory_month" text;--> statement-breakpoint
ALTER TABLE "identity"."person" ADD COLUMN "allow_memories" boolean DEFAULT true NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "game_post_memory_month_uq" ON "play"."game_post" ("memory_month");