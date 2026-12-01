-- Launch prices in BRL (decided 01/12/2026). Flat per plan: per_staff_cents = 0, so staff count
-- never changes the price; the staff cap comes from plans.max_staff. Other currencies come later.

-- +goose Up

INSERT INTO plan_prices (plan_id, currency, base_cents, included_staff, per_staff_cents) VALUES
    ('SOLO',     'BRL',  5990,  1, 0),
    ('TEAM',     'BRL', 11990, 10, 0),
    ('BUSINESS', 'BRL', 19990,  1, 0);

-- +goose Down

DELETE FROM plan_prices WHERE currency = 'BRL';
