package postgres

import (
	"context"
	"fmt"
	"sync"

	"flipbook/server-go/internal/platform/clerk"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

// DBTX is satisfied by both *pgxpool.Pool and pgx.Tx.
type DBTX interface {
	Exec(ctx context.Context, sql string, arguments ...any) (pgconn.CommandTag, error)
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
	SendBatch(ctx context.Context, b *pgx.Batch) pgx.BatchResults
}

type txCtxKey struct{}
type memTxCtxKey struct{}

// TxManager executes functions inside a PostgreSQL transaction propagated via context.
type TxManager struct {
	pool  *pgxpool.Pool
	memMu sync.Mutex // ponytail: single-process lock emulating FOR UPDATE in in-memory fallback
}

// NewTxManager constructs a TxManager.
func NewTxManager(pool *pgxpool.Pool) *TxManager {
	return &TxManager{pool: pool}
}

// Conn returns the active pgx.Tx from ctx if inside WithTx, otherwise returns the pool (or untyped nil when pool is nil).
func (m *TxManager) Conn(ctx context.Context) DBTX {
	if m == nil {
		return nil
	}
	if tx, ok := ctx.Value(txCtxKey{}).(pgx.Tx); ok && tx != nil {
		return tx
	}
	if m.pool == nil {
		return nil
	}
	return m.pool
}

// InTx reports whether ctx carries an active database transaction (not safe for concurrent queries).
func (m *TxManager) InTx(ctx context.Context) bool {
	if ctx == nil {
		return false
	}
	tx, ok := ctx.Value(txCtxKey{}).(pgx.Tx)
	return ok && tx != nil
}

// WithTx runs fn inside a single transaction, rolling back on error or panic.
func (m *TxManager) WithTx(ctx context.Context, fn func(ctx context.Context) error) error {
	if m.pool == nil {
		if _, ok := ctx.Value(memTxCtxKey{}).(bool); ok {
			return fn(ctx)
		}
		m.memMu.Lock()
		defer m.memMu.Unlock()
		return fn(context.WithValue(ctx, memTxCtxKey{}, true))
	}
	// Reuse existing transaction if nested.
	if _, ok := ctx.Value(txCtxKey{}).(pgx.Tx); ok {
		return fn(ctx)
	}

	tx, err := m.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin tx: %w", err)
	}
	if id, ok := clerk.IdentityFromContext(ctx); ok && id.ClerkUserID != "" {
		if _, err := tx.Exec(ctx, `SELECT set_config('app.current_user_id', $1, true)`, id.ClerkUserID); err != nil {
			_ = tx.Rollback(ctx)
			return fmt.Errorf("set rls user context: %w", err)
		}
	}

	txCtx := context.WithValue(ctx, txCtxKey{}, tx)
	defer func() {
		if r := recover(); r != nil {
			_ = tx.Rollback(ctx)
			panic(r)
		}
	}()

	if err := fn(txCtx); err != nil {
		_ = tx.Rollback(ctx)
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit tx: %w", err)
	}
	return nil
}
