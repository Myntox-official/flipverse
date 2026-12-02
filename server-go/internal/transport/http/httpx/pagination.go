package httpx

import (
	"net/http"
	"strconv"
)

// Page is a reusable paginated list envelope.
type Page[T any] struct {
	Items  []T `json:"items"`
	Total  int `json:"total"`
	Limit  int `json:"limit"`
	Offset int `json:"offset"`
}

// ParseOffsetPage parses bounded limit/offset pagination parameters from r.
func ParseOffsetPage(r *http.Request, defaultLimit, maxLimit int) (limit, offset int) {
	if defaultLimit <= 0 {
		defaultLimit = 20
	}
	if maxLimit <= 0 {
		maxLimit = 100
	}
	q := r.URL.Query()
	limit, _ = strconv.Atoi(q.Get("limit"))
	if limit <= 0 {
		limit = defaultLimit
	}
	if limit > maxLimit {
		limit = maxLimit
	}
	offset, _ = strconv.Atoi(q.Get("offset"))
	if offset < 0 {
		offset = 0
	}
	if page, err := strconv.Atoi(q.Get("page")); err == nil && page > 1 && q.Get("offset") == "" {
		offset = (page - 1) * limit
	}
	return limit, offset
}
