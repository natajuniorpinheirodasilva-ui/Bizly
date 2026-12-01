-- Commission per professional. The rate lives on the membership (basis points: 4000 = 40%).
-- Each COMPLETED appointment keeps the commission of the moment it was completed, so changing a rate
-- later doesn't rewrite what was already paid. A trigger sets it, so every code path agrees.

-- +goose Up
ALTER TABLE memberships ADD COLUMN commission_bps integer NOT NULL DEFAULT 0
    CHECK (commission_bps BETWEEN 0 AND 10000);
ALTER TABLE appointments ADD COLUMN commission_cents bigint CHECK (commission_cents >= 0);

-- +goose StatementBegin
CREATE FUNCTION set_appointment_commission() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.status <> 'COMPLETED' OR NEW.staff_user_id IS NULL THEN
        NEW.commission_cents := NULL;
    -- (re)compute when it becomes completed or when what the commission depends on changes;
    -- otherwise keep the stored value (a later rate change doesn't touch it)
    ELSIF TG_OP = 'INSERT'
       OR OLD.status <> 'COMPLETED'
       OR OLD.price_cents <> NEW.price_cents
       OR OLD.staff_user_id IS DISTINCT FROM NEW.staff_user_id THEN
        NEW.commission_cents := COALESCE((
            SELECT round(NEW.price_cents * m.commission_bps / 10000.0)
            FROM memberships m
            WHERE m.company_id = NEW.company_id AND m.user_id = NEW.staff_user_id), 0);
    END IF;
    RETURN NEW;
END $$;
-- +goose StatementEnd

CREATE TRIGGER trg_appointments_commission
    BEFORE INSERT OR UPDATE ON appointments
    FOR EACH ROW EXECUTE FUNCTION set_appointment_commission();

-- existing completed appointments: no rate was set, so no commission
UPDATE appointments SET commission_cents = 0 WHERE status = 'COMPLETED' AND staff_user_id IS NOT NULL;

CREATE INDEX idx_appointments_company_staff_start ON appointments (company_id, staff_user_id, starts_at);

-- +goose Down
DROP INDEX idx_appointments_company_staff_start;
DROP TRIGGER trg_appointments_commission ON appointments;
DROP FUNCTION set_appointment_commission();
ALTER TABLE appointments DROP COLUMN commission_cents;
ALTER TABLE memberships DROP COLUMN commission_bps;
