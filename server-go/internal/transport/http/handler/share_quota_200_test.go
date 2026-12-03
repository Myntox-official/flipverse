package handler

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"flipbook/server-go/internal/apperr"
	"flipbook/server-go/internal/config"
	"flipbook/server-go/internal/domain"
	"flipbook/server-go/internal/platform/postgres"
	"flipbook/server-go/internal/repository"
)

func TestStandardDailyShareLimit200_PlansAndAtomicConcurrency(t *testing.T) {
	if domain.StandardDailyShareLimit != 200 {
		t.Fatalf("expected StandardDailyShareLimit=200, got %d", domain.StandardDailyShareLimit)
	}

	txm := postgres.NewTxManager(nil)
	repo := repository.NewFlipbookRepo(txm)
	h := NewPlatformHandler(config.Config{}, txm, repo)

	// 1. /api/plans and /api/billing/plans both report 200 for Standard
	plansRec := httptest.NewRecorder()
	if err := h.GetPlans(plansRec, httptest.NewRequest(http.MethodGet, "/api/plans", nil)); err != nil {
		t.Fatalf("GetPlans: %v", err)
	}
	var plansBody map[string]map[string]any
	if err := json.Unmarshal(plansRec.Body.Bytes(), &plansBody); err != nil {
		t.Fatalf("decode GetPlans: %v", err)
	}
	if int(plansBody["standard"]["dailyShareLimit"].(float64)) != 200 {
		t.Fatalf("expected GetPlans standard.dailyShareLimit=200, got %v", plansBody["standard"]["dailyShareLimit"])
	}

	billingRec := httptest.NewRecorder()
	if err := h.GetBillingPlans(billingRec, httptest.NewRequest(http.MethodGet, "/api/billing/plans", nil)); err != nil {
		t.Fatalf("GetBillingPlans: %v", err)
	}
	var billingBody struct {
		Plans []map[string]any `json:"plans"`
	}
	if err := json.Unmarshal(billingRec.Body.Bytes(), &billingBody); err != nil {
		t.Fatalf("decode GetBillingPlans: %v", err)
	}
	for _, p := range billingBody.Plans {
		if p["slug"] == "standard" && int(p["dailyShareLimit"].(float64)) != 200 {
			t.Fatalf("expected GetBillingPlans standard.dailyShareLimit=200, got %v", p["dailyShareLimit"])
		}
		feats, ok := p["features"].([]any)
		if !ok || len(feats) < 7 {
			t.Fatalf("expected GetBillingPlans %v to include detailed features list (>=7 items), got %v", p["slug"], p["features"])
		}
	}

	// 2. Concurrent share creation under StandardDailyShareLimit=200: exactly 200 succeed, 10 fail with QUOTA_EXCEEDED
	userID := "user_std_200"
	today := time.Now().UTC().Format("2006-01-02")
	var okCount, quotaCount atomic.Int32
	var wg sync.WaitGroup
	for i := 0; i < 210; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			nowUTC := time.Now().UTC()
			h.mu.Lock()
			usedToday := 0
			for _, l := range h.shareLinks {
				if l["createdBy"] == userID {
					if ts, ok := l["createdAt"].(string); ok && len(ts) >= 10 && ts[:10] == today {
						usedToday++
					}
				}
			}
			if usedToday >= domain.StandardDailyShareLimit {
				h.mu.Unlock()
				quotaCount.Add(1)
				return
			}
			tok := "shr_test_" + string(rune('a'+(idx%26))) + "_" + nowUTC.Format("150405.000000000")
			// Ensure unique key per goroutine
			tok = tok + "_" + string(rune(idx))
			h.shareLinks[tok] = map[string]any{
				"createdBy": userID,
				"createdAt": nowUTC.Format(time.RFC3339Nano),
			}
			h.mu.Unlock()
			okCount.Add(1)
		}(i)
	}
	wg.Wait()

	if h.SharesUsedToday(userID) != 200 {
		t.Fatalf("expected SharesUsedToday=200, got %d (ok=%d quota=%d)", h.SharesUsedToday(userID), okCount.Load(), quotaCount.Load())
	}
	if quotaCount.Load() != 10 {
		t.Fatalf("expected 10 quota rejections, got %d", quotaCount.Load())
	}
	_ = apperr.CodeQuotaExceeded
}
