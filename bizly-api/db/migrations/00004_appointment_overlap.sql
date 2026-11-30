-- The database itself refuses two active appointments of the same professional at overlapping times.
-- The API checks first to return a friendly message; this constraint closes the race between two
-- requests booking the same slot at the same moment. Cancelled and no-show don't hold the slot.
-- Ranges are [start, end), so back-to-back appointments (10:00-10:30 and 10:30-11:00) are allowed.

-- +goose Up
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE appointments ADD CONSTRAINT appointments_no_overlap
    EXCLUDE USING gist (
        company_id    WITH =,
        staff_user_id WITH =,
        tstzrange(starts_at, ends_at) WITH &&
    )
    WHERE (staff_user_id IS NOT NULL AND status NOT IN ('CANCELLED', 'NO_SHOW'));

-- +goose Down
ALTER TABLE appointments DROP CONSTRAINT appointments_no_overlap;
