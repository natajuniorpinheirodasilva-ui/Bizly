-- Login sessions. Each login creates one; the token carries its id and every request checks that it is
-- still valid. Logging out ends that session; changing the password ends the other ones. Without this,
-- a token stayed valid for its whole lifetime (7 days) even after logout.
-- No RLS: it is read before the company is known (like users and memberships); queries filter by id/user.

-- +goose Up
CREATE TABLE sessions (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    revoked_at timestamptz,
    user_agent text,
    ip         text
);
CREATE INDEX idx_sessions_user ON sessions (user_id);

-- +goose Down
DROP TABLE sessions;
