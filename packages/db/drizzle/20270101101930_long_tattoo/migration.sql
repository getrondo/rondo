CREATE TABLE "comms"."game_offer" (
	"community_id" uuid,
	"starts_at" timestamp with time zone,
	"tg_user_id" bigint,
	"due_at" timestamp with time zone NOT NULL,
	"session_id" uuid,
	"draft" jsonb,
	CONSTRAINT "game_offer_pkey" PRIMARY KEY("community_id","starts_at")
);
--> statement-breakpoint
ALTER TABLE "comms"."admin_state" ADD COLUMN "muted_offers" uuid[] DEFAULT '{}'::uuid[] NOT NULL;--> statement-breakpoint
ALTER TABLE "comms"."game_offer" ADD CONSTRAINT "game_offer_community_id_community_id_fkey" FOREIGN KEY ("community_id") REFERENCES "org"."community"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "comms"."game_offer" ADD CONSTRAINT "game_offer_session_id_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "scheduling"."session"("id") ON DELETE SET NULL;