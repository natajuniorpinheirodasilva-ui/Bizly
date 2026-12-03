-- What professionals (STAFF) may do, chosen by the owner.

-- +goose Up
ALTER TABLE companies ADD COLUMN staff_export_clients boolean NOT NULL DEFAULT false; -- client list PDF
ALTER TABLE companies ADD COLUMN staff_edit_others    boolean NOT NULL DEFAULT true;  -- colleagues' appointments

-- +goose Down
ALTER TABLE companies DROP COLUMN staff_edit_others;
ALTER TABLE companies DROP COLUMN staff_export_clients;
