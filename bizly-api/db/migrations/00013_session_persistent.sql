-- Whether the session's cookie survives closing the browser ("remember me"): renewals keep the same kind.

-- +goose Up
ALTER TABLE sessions ADD COLUMN persistent boolean NOT NULL DEFAULT true;

-- +goose Down
ALTER TABLE sessions DROP COLUMN persistent;
