-- Notifications: the bell in the panel (notifications) and phones/browsers that get them as web push
-- (push_subscriptions). No RLS on either: the API always filters by the token's user and company ids.

-- +goose Up
CREATE TABLE notifications (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id uuid NOT NULL REFERENCES companies (id) ON DELETE CASCADE,
    user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    kind       text NOT NULL CHECK (kind IN ('booking')),
    data       jsonb NOT NULL DEFAULT '{}',
    read_at    timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_user_idx ON notifications (user_id, created_at DESC);
REVOKE ALL ON notifications FROM bizly_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON notifications TO bizly_app;

CREATE TABLE push_subscriptions (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id uuid NOT NULL REFERENCES companies (id) ON DELETE CASCADE,
    user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    endpoint   text NOT NULL UNIQUE CHECK (length(endpoint) <= 1000),
    p256dh     text NOT NULL CHECK (length(p256dh) <= 200),
    auth       text NOT NULL CHECK (length(auth) <= 100),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX push_subscriptions_user_idx ON push_subscriptions (user_id);
REVOKE ALL ON push_subscriptions FROM bizly_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON push_subscriptions TO bizly_app;

-- +goose Down
DROP TABLE push_subscriptions;
DROP TABLE notifications;
