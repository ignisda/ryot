CREATE TABLE "documentation_feedback" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"page" text NOT NULL,
	"helpful" boolean NOT NULL,
	"reason" text,
	"comment" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reviewed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "checkout_session" ADD COLUMN "acquisition" text;--> statement-breakpoint
ALTER TABLE "customer_purchase" ADD COLUMN "awaiting_first_payment" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "customer_purchase" ADD COLUMN "acquisition" text;