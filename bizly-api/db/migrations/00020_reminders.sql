-- Reminders sent by WhatsApp (when), and cancel/reschedule notices in the bell.
-- (Password links made by the platform admin use password_resets from 00001.)

-- +goose Up
ALTER TABLE appointments ADD COLUMN reminder_sent_at timestamptz;

ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN ('booking', 'cancel', 'reschedule'));

-- +goose Down
DELETE FROM notifications WHERE kind <> 'booking';
ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN ('booking'));
ALTER TABLE appointments DROP COLUMN reminder_sent_at;
