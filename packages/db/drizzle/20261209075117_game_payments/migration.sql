CREATE TYPE "finance"."game_payment_method" AS ENUM('sepa', 'ua_card', 'cash');--> statement-breakpoint
CREATE TYPE "finance"."game_payment_status" AS ENUM('claimed', 'confirmed');--> statement-breakpoint
CREATE TABLE "finance"."game_payment" (
	"id" uuid PRIMARY KEY,
	"community_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"method" "finance"."game_payment_method" NOT NULL,
	"status" "finance"."game_payment_status" NOT NULL,
	"amount_cents" bigint,
	"recorded_by" uuid,
	"confirmed_by" uuid,
	"confirmed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "game_payment_amount_ck" CHECK ("amount_cents" is null or "amount_cents" >= 0),
	CONSTRAINT "game_payment_confirmed_ck" CHECK (("status" = 'confirmed') = ("confirmed_at" is not null))
);
--> statement-breakpoint
CREATE TABLE "finance"."payee" (
	"community_id" uuid PRIMARY KEY,
	"recipient_name" text,
	"iban" text,
	"bic" text,
	"card_holder" text,
	"card_number" text,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payee_iban_ck" CHECK ("iban" is null or "iban" ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$'),
	CONSTRAINT "payee_card_ck" CHECK (("card_holder" is null) = ("card_number" is null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "game_payment_session_person_uq" ON "finance"."game_payment" ("session_id","person_id");--> statement-breakpoint
ALTER TABLE "finance"."game_payment" ADD CONSTRAINT "game_payment_community_id_community_id_fkey" FOREIGN KEY ("community_id") REFERENCES "org"."community"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "finance"."game_payment" ADD CONSTRAINT "game_payment_session_id_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "scheduling"."session"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "finance"."game_payment" ADD CONSTRAINT "game_payment_person_id_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "identity"."person"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "finance"."game_payment" ADD CONSTRAINT "game_payment_recorded_by_person_id_fkey" FOREIGN KEY ("recorded_by") REFERENCES "identity"."person"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "finance"."game_payment" ADD CONSTRAINT "game_payment_confirmed_by_person_id_fkey" FOREIGN KEY ("confirmed_by") REFERENCES "identity"."person"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "finance"."payee" ADD CONSTRAINT "payee_community_id_community_id_fkey" FOREIGN KEY ("community_id") REFERENCES "org"."community"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "finance"."payee" ADD CONSTRAINT "payee_updated_by_person_id_fkey" FOREIGN KEY ("updated_by") REFERENCES "identity"."person"("id") ON DELETE SET NULL;