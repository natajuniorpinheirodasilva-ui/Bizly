-- Preferred interface language per user. Add new locales to the CHECK as they are translated.

-- +goose Up
ALTER TABLE users ADD COLUMN locale text NOT NULL DEFAULT 'en' CHECK (locale IN ('en', 'pt-BR'));

-- +goose Down
ALTER TABLE users DROP COLUMN locale;
