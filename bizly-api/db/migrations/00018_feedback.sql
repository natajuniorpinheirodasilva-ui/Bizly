-- Suggestions and problems sent from the panel during the beta; read on the admin page.
-- No RLS: the API only inserts with the token's ids, and only the platform admin reads.

-- +goose Up
CREATE TABLE feedback (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id uuid NOT NULL REFERENCES companies (id) ON DELETE CASCADE,
    user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    page       text NOT NULL DEFAULT '' CHECK (length(page) <= 200),
    message    text NOT NULL CHECK (length(message) BETWEEN 1 AND 2000),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX feedback_created_idx ON feedback (created_at DESC);
CREATE INDEX feedback_user_idx ON feedback (user_id, created_at);
REVOKE ALL ON feedback FROM bizly_app;
GRANT SELECT, INSERT ON feedback TO bizly_app;

-- +goose Down
DROP TABLE feedback;
