-- Accounts (username + password), auth sessions, real recipe on generation jobs, tags on cards.
ALTER TABLE "oc_card" ADD COLUMN "creator_user_id" UUID;
ALTER TABLE "oc_card" ADD COLUMN "tags" TEXT NOT NULL DEFAULT '';

ALTER TABLE "demo_account" ADD COLUMN "user_id" UUID;
CREATE UNIQUE INDEX "demo_account_user_id_key" ON "demo_account"("user_id");

ALTER TABLE "generation_job" ADD COLUMN "prompt_text" TEXT;
ALTER TABLE "generation_job" ADD COLUMN "style_ids" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "generation_job" ADD COLUMN "palette" JSONB NOT NULL DEFAULT '[]';

CREATE TABLE "app_user" (
    "id" UUID NOT NULL,
    "username" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "primary_session_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "app_user_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "app_user_username_key" ON "app_user"("username");
CREATE UNIQUE INDEX "app_user_primary_session_id_key" ON "app_user"("primary_session_id");

CREATE TABLE "auth_session" (
    "token_hash" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "auth_session_pkey" PRIMARY KEY ("token_hash")
);
CREATE INDEX "auth_session_user_id_idx" ON "auth_session"("user_id");
