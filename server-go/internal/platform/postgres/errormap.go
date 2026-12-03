package postgres

import (
	"context"
	"errors"

	"flipbook/server-go/internal/apperr"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

// MapError translates low-level pgx/PostgreSQL errors into safe, canonical AppErrors without exposing SQL details.
func MapError(err error, notFoundMsg string) error {
	if err == nil {
		return nil
	}
	if errors.Is(err, context.DeadlineExceeded) {
		return apperr.New(504, apperr.CodeUpstreamTimeout, "Database operation timed out. Please retry.").WithCause(err)
	}
	if errors.Is(err, context.Canceled) {
		return apperr.New(499, apperr.Code("CLIENT_CLOSED_REQUEST"), "Request was canceled by client.")
	}
	if errors.Is(err, pgx.ErrNoRows) {
		if notFoundMsg == "" {
			notFoundMsg = "Resource not found."
		}
		return apperr.NotFound(notFoundMsg)
	}

	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) {
		switch pgErr.Code {
		case "23505":
			return apperr.Conflict(apperr.CodeConflict, "A record with that unique value already exists.")
		case "23503":
			return apperr.BadRequest("Referenced record does not exist.")
		case "22P02":
			return apperr.BadRequest("Invalid identifier format.")
		case "40001":
			return apperr.StaleVersion("Concurrent update conflict; please retry.", 0)
		case "57014":
			return apperr.New(504, apperr.CodeUpstreamTimeout, "Database query timed out.").WithCause(err)
		case "53300", "08006", "08001":
			return apperr.ServiceUnavailable("Database temporarily unavailable.", err)
		}
	}

	return apperr.Internal("Database operation failed.", err)
}
