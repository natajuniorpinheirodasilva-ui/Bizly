package httpapi

import (
	"context"
	"net/http"

	"github.com/jackc/pgx/v5"
)

// Team permissions: what professionals (STAFF) may do. Owner and admins can always do everything;
// only the owner changes these. The rules are enforced here, the screens only follow them.

type teamPermissions struct {
	StaffExportClients bool `json:"staffExportClients"` // export the client list as PDF
	StaffEditOthers    bool `json:"staffEditOthers"`    // create/change/delete colleagues' appointments
}

type queryRower interface {
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// companies has no RLS: always filter by id
func loadPermissions(ctx context.Context, db queryRower, companyID string) (teamPermissions, error) {
	var p teamPermissions
	err := db.QueryRow(ctx, "SELECT staff_export_clients, staff_edit_others FROM companies WHERE id = $1", companyID).
		Scan(&p.StaffExportClients, &p.StaffEditOthers)
	return p, err
}

// handleGetPermissions: GET /settings/permissions (everyone: the screens need it).
func (s *Server) handleGetPermissions(w http.ResponseWriter, r *http.Request) {
	p, err := loadPermissions(r.Context(), s.db, claimsFrom(r).CompanyID)
	if err != nil {
		s.logger.Error("permissions: load", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	writeJSON(w, http.StatusOK, p)
}

// handlePutPermissions: PUT /settings/permissions, owner only.
func (s *Server) handlePutPermissions(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	if claims.Role != "OWNER" {
		writeError(w, http.StatusForbidden, errForbidden)
		return
	}
	var in teamPermissions
	if err := decodeJSON(w, r, &in); err != nil {
		writeError(w, http.StatusBadRequest, errInvalidBody)
		return
	}
	if _, err := s.db.Exec(r.Context(), "UPDATE companies SET staff_export_clients = $2, staff_edit_others = $3 WHERE id = $1",
		claims.CompanyID, in.StaffExportClients, in.StaffEditOthers); err != nil {
		s.logger.Error("permissions: save", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	writeJSON(w, http.StatusOK, in)
}

// requireClientExport: managers always; professionals only if the owner allowed it.
func (s *Server) requireClientExport(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		claims := claimsFrom(r)
		if !isManager(claims.Role) {
			p, err := loadPermissions(r.Context(), s.db, claims.CompanyID)
			if err != nil {
				s.logger.Error("permissions: export check", "err", err)
				writeError(w, http.StatusInternalServerError, errInternal)
				return
			}
			if !p.StaffExportClients {
				writeError(w, http.StatusForbidden, errForbidden)
				return
			}
		}
		next(w, r)
	}
}

// checkOwnSchedule: when the owner turned "edit colleagues' appointments" off, a professional may only
// touch appointments that are theirs (every staff id given, before and after the change).
func checkOwnSchedule(ctx context.Context, tx pgx.Tx, role, userID, companyID string, staffIDs ...*string) error {
	if role != "STAFF" {
		return nil
	}
	p, err := loadPermissions(ctx, tx, companyID)
	if err != nil {
		return err
	}
	if p.StaffEditOthers {
		return nil
	}
	for _, id := range staffIDs {
		if id == nil || *id != userID {
			return newHTTPError(http.StatusForbidden, errAppointmentNotYours)
		}
	}
	return nil
}
