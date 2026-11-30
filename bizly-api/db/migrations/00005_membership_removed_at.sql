-- Removing someone from the team keeps the membership row (removed_at set) instead of deleting it:
-- deleting would null appointments.staff_user_id and erase who did each appointment (needed for
-- history and commissions). Active members are the rows with removed_at IS NULL.

-- +goose Up
ALTER TABLE memberships ADD COLUMN removed_at timestamptz;

-- +goose Down
ALTER TABLE memberships DROP COLUMN removed_at;
