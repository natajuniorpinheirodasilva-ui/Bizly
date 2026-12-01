package httpapi

import (
	"net/http"
	"strconv"
	"strings"
)

type pageResponse[T any] struct {
	Items []T `json:"items"`
	Total int `json:"total"`
	Page  int `json:"page"`
	Limit int `json:"limit"`
}

const (
	defaultLimit = 20
	maxLimit     = 100
	// keeps (page-1)*limit far from int overflow, which would become a negative OFFSET
	maxPage = 1_000_000
)

var likeEscaper = strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)

func parsePagination(r *http.Request) (page, limit int) {
	q := r.URL.Query()

	pageStr := q.Get("page")
	page, err := strconv.Atoi(pageStr)
	if err != nil || page < 1 {
		page = 1
	}
	if page > maxPage {
		page = maxPage
	}

	limitStr := q.Get("limit")
	limit, err = strconv.Atoi(limitStr)

	if err != nil || limit < 1 {
		limit = defaultLimit
	}

	if limit > maxLimit {
		limit = maxLimit
	}

	return page, limit
}

// searchPattern builds the ILIKE pattern for ?q=. Invalid UTF-8 (e.g. a terminal sending Latin-1)
// is dropped: Postgres rejects it and the search would fail with a 500.
func searchPattern(r *http.Request) string {
	q := strings.ToValidUTF8(r.URL.Query().Get("q"), "")
	q = likeEscaper.Replace(strings.TrimSpace(q))

	return "%" + q + "%"
}
