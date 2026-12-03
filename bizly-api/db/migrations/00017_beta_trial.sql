-- Beta: trials last 60 days while nobody pays. Trials already running get the same length.

-- +goose Up
UPDATE subscriptions SET trial_ends_at = created_at + interval '60 days', updated_at = now()
WHERE status = 'TRIALING' AND trial_ends_at < created_at + interval '60 days';

-- +goose Down
-- nothing: shortening running trials back would lock out testers
SELECT 1;
