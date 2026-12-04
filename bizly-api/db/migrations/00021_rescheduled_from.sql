-- A client who moves an appointment through their link gets a new row pointing to the old one.
-- Those rows don't count toward the plan's online booking quota.

-- +goose Up
ALTER TABLE appointments ADD COLUMN rescheduled_from uuid REFERENCES appointments (id) ON DELETE SET NULL;

-- +goose Down
ALTER TABLE appointments DROP COLUMN rescheduled_from;
