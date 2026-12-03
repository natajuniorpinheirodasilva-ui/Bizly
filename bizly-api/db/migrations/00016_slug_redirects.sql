-- Old booking addresses keep leading to the new one for a while after the owner changes it.
-- No RLS: like companies.slug, it is read by address before any company is known.

-- +goose Up
CREATE TABLE slug_redirects (
    old_slug   text PRIMARY KEY,
    company_id uuid NOT NULL REFERENCES companies (id) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL
);
CREATE INDEX slug_redirects_company_idx ON slug_redirects (company_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON slug_redirects TO bizly_app;

-- +goose Down
DROP TABLE slug_redirects;
