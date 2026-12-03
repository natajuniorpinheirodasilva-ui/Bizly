package httpapi

import (
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
)

// Beta feedback: anyone signed in sends a suggestion or a problem from the panel (even on a read-only
// account); the platform admin reads them. feedback has no RLS: always written with the token's ids.

const (
	feedbackMaxLen    = 2000
	feedbackPerDayMax = 20 // per person, against floods
)

// handlePostFeedback: POST /feedback {"message", "page"} → 204.
func (s *Server) handlePostFeedback(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	var in struct {
		Message string `json:"message"`
		Page    string `json:"page"`
	}
	if err := decodeJSON(w, r, &in); err != nil {
		writeError(w, http.StatusBadRequest, errInvalidBody)
		return
	}
	in.Message = strings.TrimSpace(in.Message)
	switch {
	case in.Message == "":
		writeError(w, http.StatusBadRequest, errFeedbackEmpty)
		return
	case utf8.RuneCountInString(in.Message) > feedbackMaxLen:
		writeError(w, http.StatusBadRequest, errFeedbackTooLong)
		return
	}
	page := strings.TrimSpace(in.Page)
	if !strings.HasPrefix(page, "/") || utf8.RuneCountInString(page) > 200 {
		page = ""
	}

	ctx := r.Context()
	var sent int
	err := s.db.QueryRow(ctx, "SELECT count(*) FROM feedback WHERE user_id = $1 AND created_at > now() - interval '1 day'",
		claims.Subject).Scan(&sent)
	if err == nil && sent >= feedbackPerDayMax {
		writeError(w, http.StatusTooManyRequests, errFeedbackTooMany)
		return
	}
	if err == nil {
		_, err = s.db.Exec(ctx, "INSERT INTO feedback (company_id, user_id, page, message) VALUES ($1, $2, $3, $4)",
			claims.CompanyID, claims.Subject, page, in.Message)
	}
	if err != nil {
		s.logger.Error("feedback: save", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

type adminFeedbackEntry struct {
	CompanyName string    `json:"companyName"`
	UserName    string    `json:"userName"`
	UserEmail   string    `json:"userEmail"`
	Page        string    `json:"page"`
	Message     string    `json:"message"`
	CreatedAt   time.Time `json:"createdAt"`
}

// handleAdminFeedback: GET /admin/feedback?page=&limit=, newest first.
func (s *Server) handleAdminFeedback(w http.ResponseWriter, r *http.Request, _ string) {
	ctx := r.Context()
	page, limit := parsePagination(r)
	var total int
	if err := s.db.QueryRow(ctx, "SELECT count(*) FROM feedback").Scan(&total); err != nil {
		s.logger.Error("admin feedback count", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	rows, err := s.db.Query(ctx, `
		SELECT c.name, u.name, u.email, f.page, f.message, f.created_at
		FROM feedback f JOIN companies c ON c.id = f.company_id JOIN users u ON u.id = f.user_id
		ORDER BY f.created_at DESC LIMIT $1 OFFSET $2`, limit, (page-1)*limit)
	if err != nil {
		s.logger.Error("admin feedback", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	items, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (adminFeedbackEntry, error) {
		var e adminFeedbackEntry
		err := row.Scan(&e.CompanyName, &e.UserName, &e.UserEmail, &e.Page, &e.Message, &e.CreatedAt)
		return e, err
	})
	if err != nil {
		s.logger.Error("admin feedback scan", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	writeJSON(w, http.StatusOK, pageResponse[adminFeedbackEntry]{Items: items, Total: total, Page: page, Limit: limit})
}
