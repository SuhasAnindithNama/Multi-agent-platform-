-- Applies only to the Python service's dedicated PostgreSQL database, never Lovable Cloud.
-- The configured PostgreSQL login owns these tables; no Cloud auth roles are required.
CREATE TABLE runs (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL,
    question text NOT NULL,
    status text NOT NULL DEFAULT 'running' CHECK (status IN ('running','passed','insufficient_evidence','error')),
    workflow text NOT NULL CHECK (workflow IN ('ask','compare')),
    provider text NOT NULL DEFAULT 'anthropic' CHECK (provider = 'anthropic'),
    model text NOT NULL,
    answer jsonb,
    reason text,
    started_at timestamptz NOT NULL DEFAULT now(),
    finished_at timestamptz
);
GRANT SELECT, INSERT, UPDATE, DELETE ON runs TO CURRENT_USER;
CREATE INDEX runs_user_started_idx ON runs (user_id, started_at DESC);
CREATE TABLE run_steps (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL,
    run_id uuid NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
    agent text NOT NULL,
    workflow text NOT NULL CHECK (workflow IN ('ask','compare')),
    input jsonb,
    output jsonb,
    latency_ms int NOT NULL DEFAULT 0,
    tokens_in int,
    tokens_out int,
    error text,
    created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON run_steps TO CURRENT_USER;
CREATE INDEX run_steps_run_id_idx ON run_steps(run_id);
CREATE INDEX run_steps_user_id_idx ON run_steps(user_id);
CREATE TABLE claim_checks (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL,
    run_id uuid NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
    attempt int NOT NULL DEFAULT 1 CHECK (attempt IN (1,2)),
    claim_index int NOT NULL,
    claim text NOT NULL,
    chunk_id uuid,
    verdict text NOT NULL CHECK (verdict IN ('pass','fail')),
    reason text
);
GRANT SELECT, INSERT, UPDATE, DELETE ON claim_checks TO CURRENT_USER;
CREATE INDEX claim_checks_run_id_idx ON claim_checks(run_id);
CREATE INDEX claim_checks_user_id_idx ON claim_checks(user_id);