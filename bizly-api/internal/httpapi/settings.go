package httpapi

import (
	"net/http"
	"regexp"
	"sort"

	"bizly-api/internal/database"

	"github.com/jackc/pgx/v5"
)

// companies has no RLS (it is read at login); every query filters by the token's company id.
type companyResponse struct {
	Name            string  `json:"name"`
	Email           *string `json:"email"`
	Phone           *string `json:"phone"`
	Address         *string `json:"address"`
	Website         *string `json:"website"`
	TaxID           *string `json:"taxId"`
	Currency        string  `json:"currency"`
	Timezone        string  `json:"timezone"`
	DefaultDuration int     `json:"defaultDuration"`
}

func (s *Server) handleGetCompany(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	if claims == nil {
		writeError(w, http.StatusUnauthorized, errNotAuthenticated)
		return
	}

	var c companyResponse
	err := s.db.QueryRow(r.Context(), `
		SELECT name, email, phone, address, website, tax_id, currency, timezone, default_duration_min
		FROM companies WHERE id = $1`, claims.CompanyID).
		Scan(&c.Name, &c.Email, &c.Phone, &c.Address, &c.Website, &c.TaxID, &c.Currency, &c.Timezone, &c.DefaultDuration)
	if isNotFound(err) {
		writeError(w, http.StatusNotFound, errCompanyNotFound)
		return
	}
	if err != nil {
		s.logger.Error("get company", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	writeJSON(w, http.StatusOK, c)
}

// businessHour uses the names the frontend already reads. dayOfWeek: 0 = Sunday ... 6 = Saturday.
type businessHour struct {
	DayOfWeek int    `json:"dayOfWeek"`
	StartTime string `json:"startTime"` // HH:MM
	EndTime   string `json:"endTime"`
}

var hhmm = regexp.MustCompile(`^([01]\d|2[0-3]):[0-5]\d$`)

func validateHours(hours []businessHour) error {
	seen := map[int]bool{}
	for _, h := range hours {
		switch {
		case h.DayOfWeek < 0 || h.DayOfWeek > 6:
			return errHoursInvalidDay
		case seen[h.DayOfWeek]:
			return errHoursDuplicateDay
		case !hhmm.MatchString(h.StartTime) || !hhmm.MatchString(h.EndTime):
			return errHoursInvalidTime
		case h.StartTime >= h.EndTime: // "HH:MM" strings compare like times
			return errHoursOpenAfter
		}
		seen[h.DayOfWeek] = true
	}
	return nil
}

func (s *Server) handleGetHours(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	if claims == nil {
		writeError(w, http.StatusUnauthorized, errNotAuthenticated)
		return
	}

	ctx := r.Context()
	hours := []businessHour{}
	err := database.WithTenant(ctx, s.db, claims.CompanyID, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT day_of_week, to_char(opens_at, 'HH24:MI'), to_char(closes_at, 'HH24:MI')
			FROM business_hours ORDER BY day_of_week`)
		if err != nil {
			return err
		}
		hours, err = pgx.CollectRows(rows, func(row pgx.CollectableRow) (businessHour, error) {
			var h businessHour
			err := row.Scan(&h.DayOfWeek, &h.StartTime, &h.EndTime)
			return h, err
		})
		return err
	})
	if err != nil {
		s.logger.Error("get hours", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	writeJSON(w, http.StatusOK, hours)
}

// handlePutHours replaces the whole week. Days not sent are closed; an empty list means
// "no hours configured", which lets appointments be booked at any time.
func (s *Server) handlePutHours(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	if claims == nil {
		writeError(w, http.StatusUnauthorized, errNotAuthenticated)
		return
	}

	var hours []businessHour
	if err := decodeJSON(w, r, &hours); err != nil {
		writeError(w, http.StatusBadRequest, errInvalidBody)
		return
	}
	if err := validateHours(hours); err != nil {
		writeError(w, http.StatusBadRequest, asAPIError(err))
		return
	}

	ctx := r.Context()
	err := database.WithTenant(ctx, s.db, claims.CompanyID, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "DELETE FROM business_hours"); err != nil {
			return err
		}
		for _, h := range hours {
			_, err := tx.Exec(ctx,
				"INSERT INTO business_hours (company_id, day_of_week, opens_at, closes_at) VALUES ($1, $2, $3::time, $4::time)",
				claims.CompanyID, h.DayOfWeek, h.StartTime, h.EndTime)
			if err != nil {
				return err
			}
		}
		return ensureBookingReady(ctx, tx, claims.CompanyID, false)
	})
	if writeHTTPError(w, err) {
		return
	}
	if err != nil {
		s.logger.Error("put hours", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}

	sort.Slice(hours, func(i, j int) bool { return hours[i].DayOfWeek < hours[j].DayOfWeek })
	if hours == nil {
		hours = []businessHour{}
	}
	writeJSON(w, http.StatusOK, hours)
}

type memberResponse struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Role string `json:"role"`
}

// handleListMembers lists the company's people, for picking the professional of an appointment.
// memberships has no RLS; the query filters by the token's company id.
func (s *Server) handleListMembers(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	if claims == nil {
		writeError(w, http.StatusUnauthorized, errNotAuthenticated)
		return
	}

	rows, err := s.db.Query(r.Context(), `
		SELECT u.id, u.name, m.role
		FROM memberships m
		JOIN users u ON u.id = m.user_id
		WHERE m.company_id = $1 AND m.removed_at IS NULL
		ORDER BY (m.role = 'OWNER') DESC, u.name, u.id`, claims.CompanyID)
	if err != nil {
		s.logger.Error("list members", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	members, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (memberResponse, error) {
		var m memberResponse
		err := row.Scan(&m.ID, &m.Name, &m.Role)
		return m, err
	})
	if err != nil {
		s.logger.Error("list members", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	writeJSON(w, http.StatusOK, members)
}
