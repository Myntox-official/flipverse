package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"strings"
	"time"

	"flipbook/server-go/internal/config"
	"flipbook/server-go/internal/platform/postgres"
	"flipbook/server-go/internal/repository"
	"flipbook/server-go/internal/util"
)

type clerkAPIUser struct {
	ID             string `json:"id"`
	FirstName      string `json:"first_name"`
	LastName       string `json:"last_name"`
	ImageURL       string `json:"image_url"`
	UpdatedAt      int64  `json:"updated_at"`
	EmailAddresses []struct {
		EmailAddress string `json:"email_address"`
		Verification struct {
			Status string `json:"status"`
		} `json:"verification"`
	} `json:"email_addresses"`
}

func main() {
	execute := flag.Bool("execute", false, "Apply identity repairs to Neon PostgreSQL (defaults to dry-run)")
	dryRun := flag.Bool("dry-run", true, "Preview drift without modifying Neon PostgreSQL")
	flag.Parse()

	applyChanges := *execute || !*dryRun
	log := slog.New(slog.NewJSONHandler(os.Stdout, nil))

	cfg, err := config.Load()
	if err != nil {
		log.Error("reconcile_config_failed", slog.String("error", err.Error()))
		os.Exit(1)
	}
	if cfg.ClerkSecretKey == "" || cfg.DatabaseURL == "" {
		log.Error("reconcile_missing_env", slog.String("detail", "CLERK_SECRET_KEY and DATABASE_URL are required"))
		os.Exit(1)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
	defer cancel()

	pool, err := postgres.NewPool(ctx, cfg.DatabaseURL)
	if err != nil {
		log.Error("reconcile_db_connect_failed", slog.String("error", err.Error()))
		os.Exit(1)
	}
	defer pool.Close()

	txm := postgres.NewTxManager(pool)
	users := repository.NewUserRepo(txm)
	workspaces := repository.NewWorkspaceRepo(txm)
	httpClient := util.SharedHTTPClient(10 * time.Second)

	var scanned, created, updated, drifted, errorsCount int
	seenIDs := make(map[string]struct{})

	for offset := 0; ; offset += 100 {
		url := fmt.Sprintf("https://api.clerk.com/v1/users?limit=100&offset=%d", offset)
		req, _ := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
		req.Header.Set("Authorization", "Bearer "+cfg.ClerkSecretKey)
		resp, err := httpClient.Do(req)
		if err != nil {
			errorsCount++
			log.Error("reconcile_clerk_fetch_failed", slog.Int("offset", offset), slog.String("error", err.Error()))
			break
		}
		var page []clerkAPIUser
		decErr := json.NewDecoder(resp.Body).Decode(&page)
		util.DrainAndClose(resp.Body)
		if resp.StatusCode != http.StatusOK || decErr != nil {
			errorsCount++
			log.Error("reconcile_clerk_decode_failed", slog.Int("status", resp.StatusCode))
			break
		}
		if len(page) == 0 {
			break
		}

		for _, cu := range page {
			scanned++
			seenIDs[cu.ID] = struct{}{}
			email := ""
			verified := false
			if len(cu.EmailAddresses) > 0 {
				email = strings.ToLower(strings.TrimSpace(cu.EmailAddresses[0].EmailAddress))
				verified = cu.EmailAddresses[0].Verification.Status == "verified"
			}
			fullName := strings.TrimSpace(strings.TrimSpace(cu.FirstName) + " " + strings.TrimSpace(cu.LastName))
			clerkUpdatedAt := time.UnixMilli(cu.UpdatedAt).UTC()
			if cu.UpdatedAt == 0 {
				clerkUpdatedAt = time.Now().UTC()
			}

			existing, getErr := users.GetByID(ctx, cu.ID)
			if getErr != nil {
				drifted++
				if applyChanges {
					if _, upErr := users.UpsertClerkIdentity(ctx, cu.ID, email, fullName, cu.ImageURL, verified, clerkUpdatedAt); upErr != nil {
						errorsCount++
						continue
					}
					_, _, _ = workspaces.EnsurePersonal(ctx, cu.ID, email, fullName)
					created++
				}
				continue
			}

			if !strings.EqualFold(existing.Email, email) || existing.Name != fullName {
				drifted++
				if applyChanges {
					if applied, upErr := users.UpsertClerkIdentity(ctx, cu.ID, email, fullName, cu.ImageURL, verified, clerkUpdatedAt); upErr != nil {
						errorsCount++
					} else if applied {
						updated++
					}
				}
			}
		}

		if len(page) < 100 {
			break
		}
	}

	var orphaned int
	rows, err := pool.Query(ctx, `SELECT id FROM public.profiles WHERE deleted_at IS NULL`)
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var id string
			if rows.Scan(&id) == nil {
				if _, ok := seenIDs[id]; !ok {
					orphaned++
				}
			}
		}
	}

	log.Info("reconcile_clerk_summary",
		slog.Bool("execute", applyChanges),
		slog.String("sync_source", "reconcile"),
		slog.Int("scanned", scanned),
		slog.Int("drifted", drifted),
		slog.Int("created", created),
		slog.Int("updated", updated),
		slog.Int("orphaned_in_neon", orphaned),
		slog.Int("errors", errorsCount),
	)
}
