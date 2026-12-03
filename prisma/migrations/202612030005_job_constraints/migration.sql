ALTER TABLE outbox_jobs ADD COLUMN queue_name text NOT NULL DEFAULT 'mail';
ALTER TABLE outbox_jobs ADD CONSTRAINT outbox_state CHECK(state IN ('PENDING','PROCESSING','DONE','FAILED','EXPIRED'));
ALTER TABLE outbox_jobs ADD CONSTRAINT outbox_attempts CHECK(attempts>=0 AND lease_fence>=0);
ALTER TABLE outbox_jobs ADD CONSTRAINT outbox_queue_name CHECK(length(queue_name) BETWEEN 1 AND 100);
CREATE INDEX outbox_queue_ready ON outbox_jobs(queue_name,state,available_at);
