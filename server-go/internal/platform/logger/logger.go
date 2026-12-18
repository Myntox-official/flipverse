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
type errKey struct{}

type requestErrorSlot struct {
	mu  sync.Mutex
	val string
}

// WithErrorRecorder attaches a per-request error slot for concise 4xx/5xx access logging.
func WithErrorRecorder(ctx context.Context) context.Context {
	return context.WithValue(ctx, errKey{}, &requestErrorSlot{})
}

// RecordRequestError records a concise CODE:"message" summary on ctx for access logging.
func RecordRequestError(ctx context.Context, code, msg string) {
	if ctx == nil {
		return
	}
	slot, ok := ctx.Value(errKey{}).(*requestErrorSlot)
	if !ok || slot == nil {
		return
	}
	if len(msg) > 80 {
		msg = msg[:77] + "..."
	}
	summary := fmt.Sprintf("%s:%q", code, msg)
	if code == "" {
		summary = fmt.Sprintf("%q", msg)
	}
	slot.mu.Lock()
	slot.val = summary
	slot.mu.Unlock()
}

// RequestError retrieves the recorded error summary from ctx, if any.
func RequestError(ctx context.Context) string {
	if ctx == nil {
		return ""
	}
	slot, ok := ctx.Value(errKey{}).(*requestErrorSlot)
	if !ok || slot == nil {
		return ""
	}
	slot.mu.Lock()
	defer slot.mu.Unlock()
	return slot.val
}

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

// IsJSONLogger reports whether log writes structured JSON (production / LOG_FORMAT=json).
func IsJSONLogger(log *slog.Logger) bool {
	if log != nil {
		if _, ok := log.Handler().(*slog.JSONHandler); ok {
			return true
		}
	}
	return strings.EqualFold(os.Getenv("NODE_ENV"), "production") ||
		strings.EqualFold(os.Getenv("APP_ENV"), "production") ||
		strings.EqualFold(os.Getenv("LOG_FORMAT"), "json")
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

	if env == "production" || strings.EqualFold(os.Getenv("LOG_FORMAT"), "json") {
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
		debug:   strings.EqualFold(os.Getenv("LOG_LEVEL"), "debug"),
	})
}

type prettyHandler struct {
	mu      sync.Mutex
	w       io.Writer
	level   slog.Level
	noColor bool
	debug   bool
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
		debug:   h.debug,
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
		debug:   h.debug,
		attrs:   append([]slog.Attr(nil), h.attrs...),
		groups:  append(append([]string(nil), h.groups...), name),
	}
	return next
}

func (h *prettyHandler) Handle(_ context.Context, r slog.Record) error {
	if r.Message == "http_request" {
		return h.handleHTTPRequest(r)
	}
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

func (h *prettyHandler) handleHTTPRequest(r slog.Record) error {
	var (
		reqID     string
		method    string
		path      string
		status    int64
		latencyMs float64
		userID    string
		errText   string
		slow      bool
		stages    []string
	)
	collect := func(a slog.Attr) {
		a.Value = a.Value.Resolve()
		if a.Equal(slog.Attr{}) {
			return
		}
		a = redactAttr(a)
		switch a.Key {
		case "request_id":
			reqID = a.Value.String()
		case "method":
			method = a.Value.String()
		case "path":
			path = a.Value.String()
		case "status":
			status = a.Value.Int64()
		case "latency_ms":
			if a.Value.Kind() == slog.KindFloat64 {
				latencyMs = a.Value.Float64()
			} else {
				latencyMs = float64(a.Value.Int64())
			}
		case "user_id":
			userID = a.Value.String()
		case "err":
			errText = a.Value.String()
		case "slow":
			slow = a.Value.Bool()
		default:
			if strings.HasPrefix(a.Key, "stage_") && strings.HasSuffix(a.Key, "_ms") {
				name := strings.TrimSuffix(strings.TrimPrefix(a.Key, "stage_"), "_ms")
				stages = append(stages, fmt.Sprintf("%s=%dms", name, a.Value.Int64()))
			}
		}
	}
	for _, a := range h.attrs {
		collect(a)
	}
	r.Attrs(func(a slog.Attr) bool {
		collect(a)
		return true
	})

	shortReq := strings.TrimPrefix(reqID, "req_")
	if len(shortReq) > 8 {
		shortReq = shortReq[:8]
	}

	ts := r.Time.Format("15:04:05.000")
	lvlLabel := levelBadge(r.Level, h.noColor)
	statusStr := fmt.Sprintf("%d", status)
	if !h.noColor {
		switch {
		case status >= 500:
			statusStr = "\033[1;31m" + statusStr + "\033[0m"
		case status >= 400:
			statusStr = "\033[1;33m" + statusStr + "\033[0m"
		default:
			statusStr = "\033[32m" + statusStr + "\033[0m"
		}
	}

	var b strings.Builder
	b.WriteString(fmt.Sprintf("%s %s %-4s %-24s %s %6.1fms", dim(ts, h.noColor), lvlLabel, method, path, statusStr, latencyMs))
	if userID != "" {
		b.WriteString("  uid=" + userID)
	}
	if errText != "" {
		b.WriteString("  err=" + errText)
	}
	if (slow || status >= 400 || h.debug) && len(stages) > 0 {
		b.WriteString("  " + strings.Join(stages, " "))
	}
	if slow {
		if h.noColor {
			b.WriteString(" [SLOW]")
		} else {
			b.WriteString(" \033[1;33m[SLOW]\033[0m")
		}
	}
	if shortReq != "" {
		b.WriteString("  " + dim("req="+shortReq, h.noColor))
	}
	b.WriteByte('\n')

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
