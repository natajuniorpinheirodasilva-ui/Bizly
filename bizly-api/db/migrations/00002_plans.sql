-- Plans are priced per staff member and per currency. The only limit between plans is staff count.
-- Plan catalog is read-only for the API role; prices are set by migrations.

-- +goose Up

ALTER TABLE plans DROP COLUMN max_appointments_month;
ALTER TABLE plans DROP COLUMN price_cents;
ALTER TABLE plans ADD COLUMN features   text[]  NOT NULL DEFAULT '{}';
ALTER TABLE plans ADD COLUMN sort_order integer NOT NULL DEFAULT 0;

-- Monthly price = base_cents + per_staff_cents * max(0, staff - included_staff)
CREATE TABLE plan_prices (
    plan_id         text    NOT NULL REFERENCES plans (id) ON DELETE CASCADE,
    currency        text    NOT NULL CHECK (currency IN ('BRL', 'USD', 'EUR', 'GBP')),
    base_cents      bigint  NOT NULL CHECK (base_cents >= 0),
    included_staff  integer NOT NULL CHECK (included_staff >= 1),
    per_staff_cents bigint  NOT NULL CHECK (per_staff_cents >= 0),
    PRIMARY KEY (plan_id, currency)
);

-- max_staff NULL = unlimited. Prices are not decided yet, so plan_prices starts empty.
INSERT INTO plans (id, name, max_staff, features, sort_order) VALUES
    ('SOLO',     'Solo',     1,    '{}',                              1),
    ('TEAM',     'Team',     10,   '{staff_reports}',                 2),
    ('BUSINESS', 'Business', NULL, '{staff_reports,multi_location}',  3);

-- Companies created before this migration get the same 14-day trial as new sign-ups.
INSERT INTO subscriptions (company_id, plan_id, status, trial_ends_at)
SELECT c.id, 'BUSINESS', 'TRIALING', now() + interval '14 days'
FROM companies c
WHERE NOT EXISTS (SELECT 1 FROM subscriptions s WHERE s.company_id = c.id);

REVOKE INSERT, UPDATE, DELETE ON plans, plan_prices FROM bizly_app;
GRANT SELECT ON plans, plan_prices TO bizly_app;

-- +goose Down

DELETE FROM subscriptions;
DELETE FROM plans;
DROP TABLE plan_prices;
ALTER TABLE plans DROP COLUMN sort_order;
ALTER TABLE plans DROP COLUMN features;
ALTER TABLE plans ADD COLUMN price_cents bigint NOT NULL DEFAULT 0 CHECK (price_cents >= 0);
ALTER TABLE plans ADD COLUMN max_appointments_month integer CHECK (max_appointments_month > 0);
GRANT INSERT, UPDATE, DELETE ON plans TO bizly_app;
