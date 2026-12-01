package httpapi

import (
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"bizly-api/internal/database"

	"github.com/jackc/pgx/v5"
)

// Manual money entries: income that doesn't come from the schedule (product sales, one-off jobs)
// and expenses. Completed appointments count as revenue on their own (see finance.go).

const maxTransactionAmount = 10_000_000

// allowed categories per type; must match the CHECK on the transactions table
var transactionCategories = map[string]map[string]bool{
	"INCOME":  {"SERVICES": true, "PRODUCTS": true, "SUBSCRIPTIONS": true, "OTHER": true},
	"EXPENSE": {"RENT": true, "SALARIES": true, "SUPPLIES": true, "MARKETING": true, "UTILITIES": true, "TAXES": true, "OTHER": true},
}

type transactionInput struct {
	Type        string  `json:"type"` // INCOME or EXPENSE
	Category    string  `json:"category"`
	Description string  `json:"description"`
	Amount      float64 `json:"amount"` // in currency units, stored as cents
	Date        string  `json:"date"`   // YYYY-MM-DD
}

func (in *transactionInput) normalize() {
	in.Type = strings.ToUpper(strings.TrimSpace(in.Type))
	in.Category = strings.ToUpper(strings.TrimSpace(in.Category))
	if in.Category == "" {
		in.Category = "OTHER"
	}
	in.Description = strings.TrimSpace(in.Description)
	in.Date = strings.TrimSpace(in.Date)
}

func (in transactionInput) validate() error {
	categories, ok := transactionCategories[in.Type]
	switch {
	case !ok:
		return errTransactionInvalidType
	case !categories[in.Category]:
		return errTransactionInvalidCategory
	case in.Description == "":
		return errTransactionDescriptionRequired
	case utf8.RuneCountInString(in.Description) > 200:
		return errTransactionDescriptionTooLong
	// a fraction of a cent would round to 0, which the table rejects
	case amountToCents(in.Amount) <= 0 || in.Amount > maxTransactionAmount:
		return errTransactionInvalidAmount
	}
	if _, err := parseTransactionDate(in.Date); err != nil {
		return errTransactionInvalidDate
	}
	return nil
}

// parseTransactionDate accepts YYYY-MM-DD between 2000 and 2100, which keeps typos like 0202 out.
func parseTransactionDate(s string) (time.Time, error) {
	d, err := time.Parse(dateLayout, s)
	if err != nil {
		return d, err
	}
	if d.Year() < 2000 || d.Year() > 2100 {
		return d, errTransactionInvalidDate
	}
	return d, nil
}

type transactionRow struct {
	ID          string    `db:"id"`
	Type        string    `db:"type"`
	Category    string    `db:"category"`
	Description string    `db:"description"`
	AmountCents int64     `db:"amount_cents"`
	OccurredOn  time.Time `db:"occurred_on"`
}

type transactionResponse struct {
	ID          string  `json:"id"`
	Type        string  `json:"type"`
	Category    string  `json:"category"`
	Description string  `json:"description"`
	Amount      float64 `json:"amount"`
	Date        string  `json:"date"`
}

const transactionColumns = "id, type, category, description, amount_cents, occurred_on"

func (r transactionRow) response() transactionResponse {
	return transactionResponse{
		ID:          r.ID,
		Type:        r.Type,
		Category:    r.Category,
		Description: r.Description,
		Amount:      centsToAmount(r.AmountCents),
		Date:        r.OccurredOn.Format(dateLayout),
	}
}

// transactionFilter is read from the query string of the list.
type transactionFilter struct {
	Type string // "" = both
	From string // YYYY-MM-DD or ""
	To   string // inclusive
}

func parseTransactionFilter(r *http.Request) (transactionFilter, error) {
	q := r.URL.Query()
	f := transactionFilter{
		Type: strings.ToUpper(strings.TrimSpace(q.Get("type"))),
		From: strings.TrimSpace(q.Get("from")),
		To:   strings.TrimSpace(q.Get("to")),
	}
	if _, ok := transactionCategories[f.Type]; f.Type != "" && !ok {
		return f, errTransactionInvalidType
	}
	var from, to time.Time
	var err error
	if f.From != "" {
		if from, err = parseTransactionDate(f.From); err != nil {
			return f, errTransactionInvalidRange
		}
	}
	if f.To != "" {
		if to, err = parseTransactionDate(f.To); err != nil {
			return f, errTransactionInvalidRange
		}
	}
	if f.From != "" && f.To != "" && to.Before(from) {
		return f, errTransactionInvalidRange
	}
	return f, nil
}

// handleListTransactions: ?type=INCOME|EXPENSE, ?from= & ?to= (inclusive), ?q= (description), paginated.
func (s *Server) handleListTransactions(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	if claims == nil {
		writeError(w, http.StatusUnauthorized, errNotAuthenticated)
		return
	}
	filter, err := parseTransactionFilter(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, asAPIError(err))
		return
	}
	page, limit := parsePagination(r)
	offset := (page - 1) * limit
	pattern := searchPattern(r)

	// NULL turns a condition off, so one query covers every filter combination
	// (NULL, not '': Postgres may still evaluate ''::date and fail)
	const where = `
		WHERE ($1::text IS NULL OR type::text = $1)
		  AND ($2::date IS NULL OR occurred_on >= $2::date)
		  AND ($3::date IS NULL OR occurred_on <= $3::date)
		  AND description ILIKE $4`
	args := []any{nullIfEmpty(filter.Type), nullIfEmpty(filter.From), nullIfEmpty(filter.To), pattern}

	ctx := r.Context()
	rows := []transactionRow{}
	var total int
	err = database.WithTenant(ctx, s.db, claims.CompanyID, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, "SELECT count(*) FROM transactions"+where, args...).Scan(&total); err != nil {
			return err
		}
		res, err := tx.Query(ctx, `
			SELECT `+transactionColumns+` FROM transactions`+where+`
			ORDER BY occurred_on DESC, created_at DESC, id DESC
			LIMIT $5 OFFSET $6`, append(args, limit, offset)...)
		if err != nil {
			return err
		}
		rows, err = pgx.CollectRows(res, pgx.RowToStructByName[transactionRow])
		return err
	})
	if err != nil {
		s.logger.Error("list transactions", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}

	items := make([]transactionResponse, len(rows))
	for i, row := range rows {
		items[i] = row.response()
	}
	writeJSON(w, http.StatusOK, pageResponse[transactionResponse]{Items: items, Total: total, Page: page, Limit: limit})
}

func (s *Server) handleCreateTransaction(w http.ResponseWriter, r *http.Request) {
	s.saveTransaction(w, r, "")
}

func (s *Server) handleUpdateTransaction(w http.ResponseWriter, r *http.Request) {
	s.saveTransaction(w, r, r.PathValue("id"))
}

// saveTransaction creates (id == "") or replaces a transaction.
func (s *Server) saveTransaction(w http.ResponseWriter, r *http.Request, id string) {
	claims := claimsFrom(r)
	if claims == nil {
		writeError(w, http.StatusUnauthorized, errNotAuthenticated)
		return
	}

	var in transactionInput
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
	var saved transactionRow
	err := database.WithTenant(ctx, s.db, claims.CompanyID, func(tx pgx.Tx) error {
		var res pgx.Rows
		var err error
		if id == "" {
			res, err = tx.Query(ctx, `
				INSERT INTO transactions (company_id, type, category, description, amount_cents, occurred_on, created_by)
				VALUES ($1, $2, $3, $4, $5, $6, $7)
				RETURNING `+transactionColumns,
				claims.CompanyID, in.Type, in.Category, in.Description, amountToCents(in.Amount), in.Date, claims.Subject)
		} else {
			res, err = tx.Query(ctx, `
				UPDATE transactions
				SET type = $1, category = $2, description = $3, amount_cents = $4, occurred_on = $5
				WHERE id = $6
				RETURNING `+transactionColumns,
				in.Type, in.Category, in.Description, amountToCents(in.Amount), in.Date, id)
		}
		if err != nil {
			return err
		}
		saved, err = pgx.CollectOneRow(res, pgx.RowToStructByName[transactionRow])
		return err
	})
	if isNotFound(err) {
		writeError(w, http.StatusNotFound, errTransactionNotFound)
		return
	}
	if err != nil {
		s.logger.Error("save transaction", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}

	status := http.StatusOK
	if id == "" {
		status = http.StatusCreated
	}
	writeJSON(w, status, saved.response())
}

func (s *Server) handleDeleteTransaction(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	if claims == nil {
		writeError(w, http.StatusUnauthorized, errNotAuthenticated)
		return
	}
	id := r.PathValue("id")

	ctx := r.Context()
	err := database.WithTenant(ctx, s.db, claims.CompanyID, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, "DELETE FROM transactions WHERE id = $1", id)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return pgx.ErrNoRows
		}
		return nil
	})
	if isNotFound(err) {
		writeError(w, http.StatusNotFound, errTransactionNotFound)
		return
	}
	if err != nil {
		s.logger.Error("delete transaction", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
