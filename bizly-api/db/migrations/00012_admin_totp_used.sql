-- Last 2FA step used per admin, so a code works once even across API restarts.

-- +goose Up
CREATE TABLE admin_totp_used (
    admin_email text PRIMARY KEY,
    step        bigint NOT NULL,
    used_at     timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON admin_totp_used TO bizly_app;

-- +goose Down
DROP TABLE admin_totp_used;
