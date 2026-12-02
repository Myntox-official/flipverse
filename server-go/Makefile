.PHONY: run test test-race lint build migrate-up

run:
	go run ./cmd/api

test:
	go test -count=1 ./...

test-race:
	go test -race -count=1 ./...

lint:
	go vet ./...
	@if command -v golangci-lint >/dev/null 2>&1; then golangci-lint run ./...; else echo "golangci-lint not installed; ran go vet"; fi

build:
	go build -o bin/api ./cmd/api
	go build -o bin/migrate ./cmd/migrate

migrate-up:
	go run ./cmd/migrate
