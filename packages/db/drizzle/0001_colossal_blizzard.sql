CREATE TABLE "daily_challenges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"challenge_date" varchar(10) NOT NULL,
	"locale" varchar(10) NOT NULL,
	"challenge_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "daily_submissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"daily_challenge_id" uuid NOT NULL,
	"player_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"raw_text" text NOT NULL,
	"normalized_text" text NOT NULL,
	"canonical_answer_id" uuid,
	"valid" boolean NOT NULL,
	"match_type" varchar(20) NOT NULL,
	"estimated_probability" double precision NOT NULL,
	"score_awarded" integer NOT NULL,
	"tier" varchar(20) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "players" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"anonymous_token_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "players_anonymous_token_hash_unique" UNIQUE("anonymous_token_hash")
);
--> statement-breakpoint
ALTER TABLE "daily_challenges" ADD CONSTRAINT "daily_challenges_challenge_id_challenges_id_fk" FOREIGN KEY ("challenge_id") REFERENCES "public"."challenges"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_submissions" ADD CONSTRAINT "daily_submissions_daily_challenge_id_daily_challenges_id_fk" FOREIGN KEY ("daily_challenge_id") REFERENCES "public"."daily_challenges"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_submissions" ADD CONSTRAINT "daily_submissions_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_submissions" ADD CONSTRAINT "daily_submissions_canonical_answer_id_canonical_answers_id_fk" FOREIGN KEY ("canonical_answer_id") REFERENCES "public"."canonical_answers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "daily_challenges_date_locale_unique" ON "daily_challenges" USING btree ("challenge_date","locale");--> statement-breakpoint
CREATE UNIQUE INDEX "daily_submissions_challenge_player_unique" ON "daily_submissions" USING btree ("daily_challenge_id","player_id");--> statement-breakpoint
CREATE UNIQUE INDEX "daily_submissions_player_request_unique" ON "daily_submissions" USING btree ("player_id","request_id");