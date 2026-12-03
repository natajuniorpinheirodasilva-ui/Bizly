package httpapi

import (
	"errors"
	"math"
	"net/http"
	"strings"
	"unicode/utf8"

	"bizly-api/internal/database"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

const (
	minServiceDuration = 5
	maxServiceDuration = 480
	maxServicePrice    = 1_000_000
	// a company's catalog is small; this only guards against runaway responses
	maxServicesListed = 500
)

// serviceInput is the body of create and update.
type serviceInput struct {
	Name        string  `json:"name"`
	Description string  `json:"description"`
	Duration    int     `json:"duration"`  // minutes
	Price       float64 `json:"price"`     // in currency units, stored as cents
	IsActive    *bool   `json:"is_active"` // optional; nil keeps the current value (active on create)
}

func (in *serviceInput) normalize() {
	in.Name = strings.TrimSpace(in.Name)
	in.Description = strings.TrimSpace(in.Description)
}

func (in serviceInput) validate() error {
	switch {
	case in.Name == "":
		return errServiceNameRequired
	case utf8.RuneCountInString(in.Name) > 120:
		return errServiceNameTooLong
	case utf8.RuneCountInString(in.Description) > 500:
		return errServiceDescriptionTooLong
	case in.Duration < minServiceDuration || in.Duration > maxServiceDuration:
		return errServiceInvalidDuration
	case in.Price < 0 || in.Price > maxServicePrice:
		return errServiceInvalidPrice
	}
	return nil
}

// serviceRow mirrors the table; serviceResponse is what the frontend reads.
type serviceRow struct {
	ID          string  `db:"id"`
	Name        string  `db:"name"`
	Description *string `db:"description"`
	DurationMin int     `db:"duration_min"`
	PriceCents  int64   `db:"price_cents"`
	IsActive    bool    `db:"is_active"`
}

type serviceResponse struct {
	ID          string  `json:"id"`
	Name        string  `json:"name"`
	Description *string `json:"description"`
	Duration    int     `json:"duration"`
	Price       float64 `json:"price"`
	IsActive    bool    `json:"is_active"`
}

const serviceColumns = "id, name, description, duration_min, price_cents, is_active"

func (r serviceRow) response() serviceResponse {
	return serviceResponse{
		ID:          r.ID,
		Name:        r.Name,
		Description: r.Description,
		Duration:    r.DurationMin,
		Price:       centsToAmount(r.PriceCents),
		IsActive:    r.IsActive,
	}
}

func amountToCents(amount float64) int64 {
	return int64(math.Round(amount * 100))
}

// handleListServices returns active services; ?include_inactive=true also returns deactivated ones
// (settings needs them, the booking form does not).
func (s *Server) handleListServices(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	if claims == nil {
		writeError(w, http.StatusUnauthorized, errNotAuthenticated)
		return
	}
	includeInactive := r.URL.Query().Get("include_inactive") == "true"

	ctx := r.Context()
	rows := []serviceRow{}
	err := database.WithTenant(ctx, s.db, claims.CompanyID, func(tx pgx.Tx) error {
		res, err := tx.Query(ctx, `
			SELECT `+serviceColumns+`
			FROM services
			WHERE is_active OR $1
			ORDER BY name, id
			LIMIT $2`, includeInactive, maxServicesListed)
		if err != nil {
			return err
		}
		rows, err = pgx.CollectRows(res, pgx.RowToStructByName[serviceRow])
		return err
	})
	if err != nil {
		s.logger.Error("list services", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}

	services := make([]serviceResponse, len(rows))
	for i, row := range rows {
		services[i] = row.response()
	}
	writeJSON(w, http.StatusOK, services)
}

func (s *Server) handleCreateService(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	if claims == nil {
		writeError(w, http.StatusUnauthorized, errNotAuthenticated)
		return
	}

	var in serviceInput
	if err := decodeJSON(w, r, &in); err != nil {
		writeError(w, http.StatusBadRequest, errInvalidBody)
		return
	}
	in.normalize()
	if err := in.validate(); err != nil {
		writeError(w, http.StatusBadRequest, asAPIError(err))
		return
	}
	active := in.IsActive == nil || *in.IsActive

	ctx := r.Context()
	var created serviceRow
	err := database.WithTenant(ctx, s.db, claims.CompanyID, func(tx pgx.Tx) error {
		res, err := tx.Query(ctx, `
			INSERT INTO services (company_id, name, description, duration_min, price_cents, is_active)
			VALUES ($1, $2, $3, $4, $5, $6)
			RETURNING `+serviceColumns,
			claims.CompanyID, in.Name, nullIfEmpty(in.Description), in.Duration, amountToCents(in.Price), active)
		if err != nil {
			return err
		}
		created, err = pgx.CollectOneRow(res, pgx.RowToStructByName[serviceRow])
		return err
	})
	if err != nil {
		s.logger.Error("create service", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}

	writeJSON(w, http.StatusCreated, created.response())
}

func (s *Server) handleUpdateService(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	if claims == nil {
		writeError(w, http.StatusUnauthorized, errNotAuthenticated)
		return
	}
	id := r.PathValue("id")

	var in serviceInput
	if err := decodeJSON(w, r, &in); err != nil {
		writeError(w, http.StatusBadRequest, errInvalidBody)
		return
	}
	in.normalize()
	if err := in.validate(); err != nil {
		writeError(w, http.StatusBadRequest, asAPIError(err))
		return
	}

	ctx := r.Context()
	var updated serviceRow
	err := database.WithTenant(ctx, s.db, claims.CompanyID, func(tx pgx.Tx) error {
		res, err := tx.Query(ctx, `
			UPDATE services
			SET name = $1, description = $2, duration_min = $3, price_cents = $4,
			    is_active = COALESCE($5, is_active)
			WHERE id = $6
			RETURNING `+serviceColumns,
			in.Name, nullIfEmpty(in.Description), in.Duration, amountToCents(in.Price), in.IsActive, id)
		if err != nil {
			return err
		}
		if updated, err = pgx.CollectOneRow(res, pgx.RowToStructByName[serviceRow]); err != nil {
			return err
		}
		// deactivating the last active service while online booking is on
		return ensureBookingReady(ctx, tx, claims.CompanyID, false)
	})
	if writeHTTPError(w, err) {
		return
	}
	if isNotFound(err) {
		writeError(w, http.StatusNotFound, errServiceNotFound)
		return
	}
	if err != nil {
		s.logger.Error("update service", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}

	writeJSON(w, http.StatusOK, updated.response())
}

// handleDeleteService deletes an unused service (204). A service already used by appointments
// is deactivated instead, so history keeps pointing to it (200 with the deactivated service).
func (s *Server) handleDeleteService(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	if claims == nil {
		writeError(w, http.StatusUnauthorized, errNotAuthenticated)
		return
	}
	id := r.PathValue("id")

	ctx := r.Context()
	var deactivated *serviceRow
	err := database.WithTenant(ctx, s.db, claims.CompanyID, func(tx pgx.Tx) error {
		var used bool
		if err := tx.QueryRow(ctx, "SELECT EXISTS (SELECT 1 FROM appointments WHERE service_id = $1)", id).Scan(&used); err != nil {
			return err
		}

		if used {
			res, err := tx.Query(ctx, "UPDATE services SET is_active = false WHERE id = $1 RETURNING "+serviceColumns, id)
			if err != nil {
				return err
			}
			row, err := pgx.CollectOneRow(res, pgx.RowToStructByName[serviceRow])
			if err != nil {
				return err
			}
			deactivated = &row
			return ensureBookingReady(ctx, tx, claims.CompanyID, false)
		}

		tag, err := tx.Exec(ctx, "DELETE FROM services WHERE id = $1", id)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return pgx.ErrNoRows
		}
		return ensureBookingReady(ctx, tx, claims.CompanyID, false)
	})
	if writeHTTPError(w, err) {
		return
	}
	if isNotFound(err) {
		writeError(w, http.StatusNotFound, errServiceNotFound)
		return
	}
	if err != nil {
		s.logger.Error("delete service", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}

	if deactivated != nil {
		writeJSON(w, http.StatusOK, deactivated.response())
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// isNotFound covers both a missing row and a malformed id (invalid uuid), which
// look the same to the caller: that resource doesn't exist for them.
func isNotFound(err error) bool {
	if errors.Is(err, pgx.ErrNoRows) {
		return true
	}
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "22P02"
}
