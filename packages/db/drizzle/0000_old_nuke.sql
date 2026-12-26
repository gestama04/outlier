CREATE TABLE "answer_aliases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"canonical_answer_id" uuid NOT NULL,
	"locale" varchar(10) NOT NULL,
	"text" text NOT NULL,
	"normalized_text" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "canonical_answers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"text" text NOT NULL,
	"normalized_text" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "challenge_answers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"challenge_id" uuid NOT NULL,
	"canonical_answer_id" uuid NOT NULL,
	"valid" boolean DEFAULT true NOT NULL,
	"prior_weight" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "challenges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"prompt" text NOT NULL,
	"locale" varchar(10) NOT NULL,
	"type" varchar(20) DEFAULT 'closed' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "answer_aliases" ADD CONSTRAINT "answer_aliases_canonical_answer_id_canonical_answers_id_fk" FOREIGN KEY ("canonical_answer_id") REFERENCES "public"."canonical_answers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "challenge_answers" ADD CONSTRAINT "challenge_answers_challenge_id_challenges_id_fk" FOREIGN KEY ("challenge_id") REFERENCES "public"."challenges"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "challenge_answers" ADD CONSTRAINT "challenge_answers_canonical_answer_id_canonical_answers_id_fk" FOREIGN KEY ("canonical_answer_id") REFERENCES "public"."canonical_answers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "answer_aliases_canonical_locale_normalized_unique" ON "answer_aliases" USING btree ("canonical_answer_id","locale","normalized_text");--> statement-breakpoint
CREATE INDEX "challenge_answers_challenge_id_idx" ON "challenge_answers" USING btree ("challenge_id");--> statement-breakpoint
CREATE UNIQUE INDEX "challenge_answers_challenge_canonical_unique" ON "challenge_answers" USING btree ("challenge_id","canonical_answer_id");