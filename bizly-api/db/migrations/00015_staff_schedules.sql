-- Per-professional working hours (with a lunch break) and days off. A professional without rows in
-- staff_schedules follows the business hours; with rows, days without a row are days off.
-- Online booking treats everything outside these as busy.

-- +goose Up
CREATE TABLE staff_schedules (
    company_id  uuid     NOT NULL REFERENCES companies (id) ON DELETE CASCADE,
    user_id     uuid     NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    day_of_week smallint NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
    starts_at   time     NOT NULL,
    ends_at     time     NOT NULL,
    break_start time,
    break_end   time,
    PRIMARY KEY (company_id, user_id, day_of_week),
    CHECK (starts_at < ends_at),
    CHECK ((break_start IS NULL) = (break_end IS NULL)),
    CHECK (break_start IS NULL OR (starts_at <= break_start AND break_start < break_end AND break_end <= ends_at))
);

CREATE TABLE staff_time_off (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id uuid NOT NULL REFERENCES companies (id) ON DELETE CASCADE,
    user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    starts_on  date NOT NULL,
    ends_on    date NOT NULL,
    note       text CHECK (length(note) <= 200),
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (starts_on <= ends_on)
);
CREATE INDEX staff_time_off_user_idx ON staff_time_off (company_id, user_id, ends_on);

ALTER TABLE staff_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_time_off  ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON staff_schedules USING (company_id = app_current_company()) WITH CHECK (company_id = app_current_company());
CREATE POLICY tenant_isolation ON staff_time_off  USING (company_id = app_current_company()) WITH CHECK (company_id = app_current_company());
GRANT SELECT, INSERT, UPDATE, DELETE ON staff_schedules, staff_time_off TO bizly_app;

-- +goose Down
DROP TABLE staff_time_off;
DROP TABLE staff_schedules;
