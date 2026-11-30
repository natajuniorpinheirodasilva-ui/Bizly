package httpapi

import (
	"errors"
	"net/http"
	"net/mail"
	"strings"
	"time"
	"unicode/utf8"

	"bizly-api/internal/database"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

type clientInput struct {
	Name  string `json:"name"`
	Email string `json:"email"`
	Phone string `json:"phone"`
}

func (in *clientInput) normalize() {
	in.Name = strings.TrimSpace(in.Name)
	in.Email = strings.TrimSpace(strings.ToLower(in.Email))
	in.Phone = strings.TrimSpace(in.Phone)
}

func (in clientInput) validate() error {
	if in.Name == "" {
		return errors.New("Name cannot be empty")
	}

	if utf8.RuneCountInString(in.Name) > 120 {
		return errors.New("Please, insert a shorter name")
	}

	if in.Email != "" {
		if addr, err := mail.ParseAddress(in.Email); err != nil || addr.Address != in.Email {
			return errors.New("Invalid email")
		}
	}

	if in.Email == "" && in.Phone == "" {
		return errors.New("Please, provide at least one contact method")
	}

	return nil
}

type updateClient struct {
	clientInput
	Status string `json:"status"`
}

// json tags: what the frontend reads; db tags: column names for pgx.RowToStructByName
type clientResponse struct {
	ID        string    `json:"id"         db:"id"`
	Name      string    `json:"name"       db:"name"`
	Email     *string   `json:"email"      db:"email"` // nullable
	Phone     *string   `json:"phone"      db:"phone"` // nullable
	Status    string    `json:"status"     db:"status"`
	CreatedAt time.Time `json:"created_at" db:"created_at"`
}

func nullIfEmpty(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

func (s *Server) handleDeleteClient(w http.ResponseWriter, r *http.Request) {
	var affected int64

	claims := claimsFrom(r)
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "Not authenticated")
		return
	}

	id := r.PathValue("id")

	ctx := r.Context()

	err := database.WithTenant(ctx, s.db, claims.CompanyID, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `
			DELETE FROM customers WHERE id = $1
		`, id)
		if err != nil {
			return err
		}

		affected = tag.RowsAffected()
		return nil
	})

	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) {
		if pgErr.Code == "22P02" {
			writeError(w, http.StatusNotFound, "Client not found")
			return
		}
	}

	if err != nil {
		s.logger.Error("client: delete client", "err", err)
		writeError(w, http.StatusInternalServerError, "Internal server error")
		return
	}

	if affected == 0 {
		writeError(w, http.StatusNotFound, "Client not found")
		return
	}

	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleUpdateClient(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "Not authenticated")
		return
	}

	id := r.PathValue("id")

	var req updateClient

	if err := decodeJSON(w, r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid body request")
		return
	}

	req.normalize()
	if err := req.validate(); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	if req.Status != "ACTIVE" && req.Status != "INACTIVE" {
		writeError(w, http.StatusBadRequest, "Invalid status")
		return
	}

	ctx := r.Context()
	var updated clientResponse

	err := database.WithTenant(ctx, s.db, claims.CompanyID, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			UPDATE customers SET name = $1, email = $2, phone = $3, status = $4
				WHERE id = $5
				RETURNING id, name, email, phone, status, created_at
		`, req.Name, nullIfEmpty(req.Email), nullIfEmpty(req.Phone), req.Status, id)
		if err != nil {
			return err
		}

		updated, err = pgx.CollectOneRow(rows, pgx.RowToStructByName[clientResponse])
		return err
	})

	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "Client not found")
		return
	}

	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) {
		switch pgErr.Code {
		case "22P02":
			writeError(w, http.StatusNotFound, "Client not found")
			return

		case "23505":
			writeError(w, http.StatusBadRequest, "A client with this email already exists")
			return
		}
	}

	if err != nil {
		s.logger.Error("client: update client", "err", err)
		writeError(w, http.StatusInternalServerError, "Internal server error")
		return
	}

	writeJSON(w, http.StatusOK, updated)
}

func (s *Server) handleCreateClient(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "Not authenticated")
		return
	}

	var req clientInput

	if err := decodeJSON(w, r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid body request")
		return
	}

	req.normalize()
	if err := req.validate(); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	ctx := r.Context()
	var created clientResponse

	err := database.WithTenant(ctx, s.db, claims.CompanyID, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx,
			`INSERT INTO customers (company_id, name, email, phone) VALUES ($1, $2, $3, $4)
			RETURNING id, name, email, phone, status, created_at
			`, claims.CompanyID, req.Name, nullIfEmpty(req.Email), nullIfEmpty(req.Phone))
		if err != nil {
			return err
		}

		created, err = pgx.CollectOneRow(rows, pgx.RowToStructByName[clientResponse])
		return err
	})

	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" {
		writeError(w, http.StatusBadRequest, "A client with this email already exists")
		return
	}
	if err != nil {
		s.logger.Error("create client", "err", err)
		writeError(w, http.StatusInternalServerError, "Internal server error")
		return
	}

	writeJSON(w, http.StatusCreated, created)
}

func (s *Server) handleListClients(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "Not authenticated")
		return
	}

	ctx := r.Context()
	clients := []clientResponse{} // empty slice, so no clients encodes as [] instead of null
	page, limit := parsePagination(r)
	pattern := searchPattern(r)
	offset := (page - 1) * limit

	// RLS limits every query in here to the caller's company
	var total int
	err := database.WithTenant(ctx, s.db, claims.CompanyID, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `
			SELECT count(*) FROM customers
			WHERE name ILIKE $1 OR email ILIKE $1
		`, pattern).Scan(&total)
		if err != nil {
			return err
		}

		rows, err := tx.Query(ctx, `
			SELECT id, name, email, phone, status, created_at
			FROM customers
			WHERE name ILIKE $1 OR email ILIKE $1
			ORDER BY created_at DESC, id DESC
			LIMIT $2 OFFSET $3`,
			pattern, limit, offset)
		if err != nil {
			return err
		}

		// = (not :=) so it fills the outer clients
		clients, err = pgx.CollectRows(rows, pgx.RowToStructByName[clientResponse])
		return err
	})
	if err != nil {
		s.logger.Error("list clients", "err", err)
		writeError(w, http.StatusInternalServerError, "Internal server error")
		return
	}

	writeJSON(w, http.StatusOK, pageResponse[clientResponse]{
		Items: clients,
		Total: total,
		Page:  page,
		Limit: limit,
	})
}
