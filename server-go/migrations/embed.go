package migrations

import "embed"

// FS embeds all SQL migration files so server-go can self-heal schema drift on startup.
//
//go:embed *.sql
var FS embed.FS
