ALTER TABLE "challenge_answers" ALTER COLUMN "prior_weight" SET DATA TYPE double precision;--> statement-breakpoint
ALTER TABLE "challenge_answers" ALTER COLUMN "prior_weight" SET DEFAULT 1;--> statement-breakpoint
ALTER TABLE "canonical_answers" ADD COLUMN "source" varchar(20) DEFAULT 'seed' NOT NULL;