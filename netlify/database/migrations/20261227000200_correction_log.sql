CREATE TABLE IF NOT EXISTS correction_log (
 id BIGSERIAL PRIMARY KEY,
 entity_type TEXT NOT NULL CHECK (entity_type IN ('contribution','order_line')),
 entity_id BIGINT NOT NULL,
 old_quantity NUMERIC(14,2) NOT NULL,
 new_quantity NUMERIC(14,2) NOT NULL,
 note TEXT,
 changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS correction_log_changed_at_idx ON correction_log(changed_at DESC);
