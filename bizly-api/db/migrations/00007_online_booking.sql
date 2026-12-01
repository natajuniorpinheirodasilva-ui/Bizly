-- Online booking: clients book on a public page (/book/{companies.slug}), no login.
-- Generic on purpose: "service", "professional" and "time" fit any appointment-based business.

-- +goose Up
ALTER TABLE companies
    ADD COLUMN booking_enabled  boolean NOT NULL DEFAULT false,
    -- shortest notice for a booking, in minutes (0 = right away, up to 7 days)
    ADD COLUMN booking_lead_min integer NOT NULL DEFAULT 60 CHECK (booking_lead_min BETWEEN 0 AND 10080),
    -- how far ahead clients can book
    ADD COLUMN booking_max_days integer NOT NULL DEFAULT 30 CHECK (booking_max_days BETWEEN 1 AND 180),
    -- distance between the start times offered
    ADD COLUMN booking_step_min integer NOT NULL DEFAULT 30 CHECK (booking_step_min IN (10, 15, 20, 30, 60));

-- not everyone takes clients (e.g. an owner who only manages)
ALTER TABLE memberships ADD COLUMN bookable boolean NOT NULL DEFAULT true;

-- who created the appointment: the team in the app, or the client on the public page
ALTER TABLE appointments ADD COLUMN source text NOT NULL DEFAULT 'STAFF' CHECK (source IN ('STAFF', 'ONLINE'));

-- the feature belongs to the top plan for now (the trial runs on it); revisit when prices are decided
UPDATE plans SET features = array_append(features, 'online_booking')
WHERE id = 'BUSINESS' AND NOT ('online_booking' = ANY (features));

-- +goose Down
UPDATE plans SET features = array_remove(features, 'online_booking');
ALTER TABLE appointments DROP COLUMN source;
ALTER TABLE memberships DROP COLUMN bookable;
ALTER TABLE companies
    DROP COLUMN booking_step_min,
    DROP COLUMN booking_max_days,
    DROP COLUMN booking_lead_min,
    DROP COLUMN booking_enabled;
