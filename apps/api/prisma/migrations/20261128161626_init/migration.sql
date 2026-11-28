-- CreateTable
CREATE TABLE "oc_card" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "creator_handle" TEXT NOT NULL,
    "creator_session_id" TEXT,
    "referral_code" TEXT NOT NULL,
    "image_url" TEXT NOT NULL,
    "model_name" TEXT NOT NULL,
    "generated_with_model" TEXT,
    "lora_stack" JSONB NOT NULL,
    "color_palette" JSONB NOT NULL,
    "prompt_tags" TEXT NOT NULL,
    "negative_prompt" TEXT NOT NULL,
    "estimated_credits" INTEGER NOT NULL,
    "parent_card_id" TEXT,
    "is_synthetic" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "oc_card_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "experiment_assignment" (
    "session_id" TEXT NOT NULL,
    "experiment_key" TEXT NOT NULL,
    "variant" TEXT NOT NULL,
    "is_forced" BOOLEAN NOT NULL DEFAULT false,
    "is_synthetic" BOOLEAN NOT NULL DEFAULT false,
    "assigned_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "experiment_assignment_pkey" PRIMARY KEY ("session_id","experiment_key")
);

-- CreateTable
CREATE TABLE "demo_account" (
    "session_id" TEXT NOT NULL,
    "handle" TEXT NOT NULL,
    "referred_by_code" TEXT,
    "credit_balance" INTEGER NOT NULL,
    "is_synthetic" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "demo_account_pkey" PRIMARY KEY ("session_id")
);

-- CreateTable
CREATE TABLE "funnel_event" (
    "id" UUID NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "oc_card_id" TEXT NOT NULL,
    "referral_code" TEXT,
    "experiment_key" TEXT NOT NULL,
    "variant" TEXT NOT NULL,
    "event_name" TEXT NOT NULL,
    "is_forced" BOOLEAN NOT NULL DEFAULT false,
    "is_synthetic" BOOLEAN NOT NULL DEFAULT false,
    "credits_used" INTEGER NOT NULL DEFAULT 0,
    "properties" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "funnel_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "generation_job" (
    "id" UUID NOT NULL,
    "session_id" TEXT NOT NULL,
    "oc_card_id" TEXT NOT NULL,
    "variant" TEXT NOT NULL,
    "is_forced" BOOLEAN NOT NULL DEFAULT false,
    "is_synthetic" BOOLEAN NOT NULL DEFAULT false,
    "model" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "latency_ms" INTEGER,
    "cost_usd" DECIMAL(10,6),
    "error_code" TEXT,
    "prompt_hash" TEXT NOT NULL,
    "image_path" TEXT,
    "credits_charged" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "generation_job_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "oc_card_referral_code_key" ON "oc_card"("referral_code");

-- CreateIndex
CREATE UNIQUE INDEX "funnel_event_idempotency_key_key" ON "funnel_event"("idempotency_key");

-- CreateIndex
CREATE INDEX "funnel_event_experiment_key_event_name_session_id_idx" ON "funnel_event"("experiment_key", "event_name", "session_id");

-- CreateIndex
CREATE INDEX "funnel_event_created_at_idx" ON "funnel_event"("created_at");

-- CreateIndex
CREATE INDEX "generation_job_session_id_created_at_idx" ON "generation_job"("session_id", "created_at");
