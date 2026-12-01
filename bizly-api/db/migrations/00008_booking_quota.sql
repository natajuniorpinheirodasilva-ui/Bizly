-- Online booking for every plan, with a monthly quota of online bookings (see bookingquota.go).
-- Past the quota the owner can opt in to pay per extra booking ("pay as you go").

-- +goose Up
ALTER TABLE companies ADD COLUMN booking_overage_enabled boolean NOT NULL DEFAULT false;

-- every plan has online booking now: the quota is what changes between plans
UPDATE plans SET features = array_remove(features, 'online_booking');

-- counting this month's online bookings runs on every public booking
CREATE INDEX idx_appointments_online_created ON appointments (company_id, created_at) WHERE source = 'ONLINE';

-- +goose Down
DROP INDEX idx_appointments_online_created;
UPDATE plans SET features = array_append(features, 'online_booking')
WHERE id = 'BUSINESS' AND NOT ('online_booking' = ANY (features));
ALTER TABLE companies DROP COLUMN booking_overage_enabled;
