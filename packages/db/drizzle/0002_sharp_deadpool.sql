ALTER TABLE "challenges" ADD COLUMN "slug" varchar(80);--> statement-breakpoint
CREATE UNIQUE INDEX "challenges_slug_locale_unique" ON "challenges" USING btree ("slug","locale");