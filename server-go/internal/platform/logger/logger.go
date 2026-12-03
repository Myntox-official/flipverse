package logger

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"os"
	"slices"
	"strings"
	"sync"
	"time"
)

type ctxKey struct{}
type stageKey struct{}

// StageRecorder collects per-stage durations in milliseconds for slow-request diagnosis.
type StageRecorder struct {
	mu     sync.Mutex
	stages map[string]int64
}

// WithStageRecorder attaches a per-request stage timing recorder onto ctx.
func WithStageRecorder(ctx context.Context) context.Context {
	return context.WithValue(ctx, stageKey{}, &StageRecorder{
		stages: make(map[string]int64, 4),
	})
}

// RecordStage records the duration of a named stage (no-op if recorder not on ctx).
func RecordStage(ctx context.Context, name string, d time.Duration) {
	if ctx == nil || name == "" {
		return
	}
	sr, ok := ctx.Value(stageKey{}).(*StageRecorder)
	if !ok || sr == nil {
		return
	}
	sr.mu.Lock()
	sr.stages[name] = d.Milliseconds()
	sr.mu.Unlock()
}

// StageAttrs returns deterministic slog attributes for recorded stages on ctx.
func StageAttrs(ctx context.Context) []any {
	if ctx == nil {
		return nil
	}
	sr, ok := ctx.Value(stageKey{}).(*StageRecorder)
	if !ok || sr == nil {
		return nil
	}
	sr.mu.Lock()
	defer sr.mu.Unlock()
	if len(sr.stages) == 0 {
		return nil
	}
	keys := make([]string, 0, len(sr.stages))
	for k := range sr.stages {
		keys = append(keys, k)
	}
	slices.Sort(keys)
	out := make([]any, 0, len(keys))
	for _, k := range keys {
		out = append(out, slog.Int64("stage_"+k+"_ms", sr.stages[k]))
	}
	return out
}

var sensitiveKeys = []string{
	"authorization",
	"cookie",
	"secret",
	"token",
	"password",
	"passcode",
	"access_key",
	"private_key",
}

func redactAttr(a slog.Attr) slog.Attr {
	lower := strings.ToLower(a.Key)
	for _, sk := range sensitiveKeys {
		if strings.Contains(lower, sk) {
			return slog.String(a.Key, "[REDACTED]")
		}
	}
	return a
}

// New creates a slog.Logger with automatic PII/secret attribute redaction.
// In production it emits structured single-line JSON; in local/development it emits pretty, complete terminal blocks.
func New(env string, w io.Writer) *slog.Logger {
	if w == nil {
		w = os.Stdout
	}
	level := slog.LevelInfo
	if env == "development" {
		level = slog.LevelDebug
	}

	if env == "production" {
		opts := &slog.HandlerOptions{
			Level: level,
			ReplaceAttr: func(_ []string, a slog.Attr) slog.Attr {
				return redactAttr(a)
			},
		}
		return slog.New(slog.NewJSONHandler(w, opts))
	}

	return slog.New(&prettyHandler{
		w:       w,
		level:   level,
		noColor: os.Getenv("NO_COLOR") != "",
	})
}

type prettyHandler struct {
	mu      sync.Mutex
	w       io.Writer
	level   slog.Level
	noColor bool
	attrs   []slog.Attr
	groups  []string
}

func (h *prettyHandler) Enabled(_ context.Context, lvl slog.Level) bool {
	return lvl >= h.level
}

func (h *prettyHandler) WithAttrs(attrs []slog.Attr) slog.Handler {
	next := &prettyHandler{
		w:       h.w,
		level:   h.level,
		noColor: h.noColor,
		attrs:   append(append([]slog.Attr(nil), h.attrs...), attrs...),
		groups:  append([]string(nil), h.groups...),
	}
	return next
}

func (h *prettyHandler) WithGroup(name string) slog.Handler {
	if name == "" {
		return h
	}
	next := &prettyHandler{
		w:       h.w,
		level:   h.level,
		noColor: h.noColor,
		attrs:   append([]slog.Attr(nil), h.attrs...),
		groups:  append(append([]string(nil), h.groups...), name),
	}
	return next
}

func (h *prettyHandler) Handle(_ context.Context, r slog.Record) error {
	var b strings.Builder

	ts := r.Time.Format("15:04:05.000")
	lvlLabel := levelBadge(r.Level, h.noColor)
	b.WriteString(fmt.Sprintf("%s %s %s\n", dim(ts, h.noColor), lvlLabel, bold(r.Message, h.noColor)))

	prefix := ""
	if len(h.groups) > 0 {
		prefix = strings.Join(h.groups, ".") + "."
	}

	writeAttr := func(a slog.Attr) {
		a.Value = a.Value.Resolve()
		if a.Equal(slog.Attr{}) {
			return
		}
		a = redactAttr(a)
		key := prefix + a.Key
		val := formatAttrValue(a.Value)
		b.WriteString(fmt.Sprintf("  %-14s %s\n", dim(key+":", h.noColor), val))
	}

	for _, a := range h.attrs {
		writeAttr(a)
	}
	r.Attrs(func(a slog.Attr) bool {
		writeAttr(a)
		return true
	})

	h.mu.Lock()
	defer h.mu.Unlock()
	_, err := io.WriteString(h.w, b.String())
	return err
}

func formatAttrValue(v slog.Value) string {
	switch v.Kind() {
	case slog.KindString:
		return v.String()
	case slog.KindGroup:
		parts := make([]string, 0, len(v.Group()))
		for _, g := range v.Group() {
			g = redactAttr(g)
			parts = append(parts, fmt.Sprintf("%s=%s", g.Key, formatAttrValue(g.Value.Resolve())))
		}
		return "{ " + strings.Join(parts, ", ") + " }"
	case slog.KindAny:
		raw := v.Any()
		if raw == nil {
			return "null"
		}
		if err, ok := raw.(error); ok {
			return err.Error()
		}
		if encoded, err := json.MarshalIndent(raw, "  ", "  "); err == nil {
			return string(encoded)
		}
		return fmt.Sprintf("%+v", raw)
	default:
		return v.String()
	}
}

func levelBadge(lvl slog.Level, noColor bool) string {
	label := fmt.Sprintf("%-5s", lvl.String())
	if noColor {
		return "[" + label + "]"
	}
	switch {
	case lvl >= slog.LevelError:
		return "\033[1;31m[" + label + "]\033[0m"
	case lvl >= slog.LevelWarn:
		return "\033[1;33m[" + label + "]\033[0m"
	case lvl >= slog.LevelInfo:
		return "\033[1;34m[" + label + "]\033[0m"
	default:
		return "\033[2;37m[" + label + "]\033[0m"
	}
}

func dim(s string, noColor bool) string {
	if noColor {
		return s
	}
	return "\033[2m" + s + "\033[0m"
}

func bold(s string, noColor bool) string {
	if noColor {
		return s
	}
	return "\033[1m" + s + "\033[0m"
}

// WithRequestID stores requestID on ctx for structured logging.
func WithRequestID(ctx context.Context, requestID string) context.Context {
	return context.WithValue(ctx, ctxKey{}, requestID)
}

// RequestIDFromContext retrieves requestID from ctx.
func RequestIDFromContext(ctx context.Context) string {
	if v, ok := ctx.Value(ctxKey{}).(string); ok {
		return v
	}
	return ""
}
