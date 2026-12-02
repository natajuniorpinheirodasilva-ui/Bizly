-- Every admin action (2FA login, plan/status changes) with before/after, reason and IP.
-- No RLS: only the admin endpoints read it, after the admin checks.

-- +goose Up
CREATE TABLE admin_audit (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    admin_email text NOT NULL,
    action      text NOT NULL,
    company_id  uuid REFERENCES companies (id) ON DELETE SET NULL,
    details     jsonb NOT NULL DEFAULT '{}',
    ip          text,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX admin_audit_created_idx ON admin_audit (created_at DESC);

-- the API may add and read entries, never change or delete them
REVOKE UPDATE, DELETE, TRUNCATE ON admin_audit FROM bizly_app;
GRANT SELECT, INSERT ON admin_audit TO bizly_app;

-- +goose Down
DROP TABLE admin_audit;
