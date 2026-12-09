# AGENTS.md

Rules and workflow for AI agents working on `github.com/TKhanhJK/RateLimiter`.

## Workflow

Follow this loop for every phase/feature:

`PLAN → DESIGN → CODE → AI TEST → MANUAL TEST → GIT COMMIT`

- Do not write implementation code before requirements and design are documented in `docs/design.md`.
- Work in small, focused phases. Stop after each phase so the developer can review and run manual checks.
- Do not modify unrelated files outside the current phase's scope.
- Never mark a phase complete until all automated checks pass and the change is ready to commit.
- Create one clean Git commit (Conventional Commits style) per completed phase after manual verification.

## Project Structure

- `limiter.go` — Public interfaces (`Limiter`), `Result`, `Rate`, and functional options.
- `internal/clock/` — Injected `Clock` interface and deterministic fake clock for tests.
- `memory/` — Sharded in-memory implementations (`TokenBucket`, `SlidingWindowCounter`, `FixedWindow`).
- `redis/` — Distributed Redis implementations with `go:embed` Lua scripts.
- `middleware/` — `net/http` rate limiting middleware.
- `examples/` — Standalone demos (`dashboard/`, `api-tiers/`) so the core library stays dependency-free.
- `benchmarks/` — Benchmarks across key counts and parallelism levels.
- `docs/design.md` — Requirements, non-goals, API, architecture, and ADRs.

## Engineering Rules

- **Go version**: Target Go 1.22+.
- **Idiomatic Go**: Small interfaces, `context.Context` as the first parameter, wrap errors with `%w`, no global mutable state, godoc comments on every exported identifier.
- **Minimal dependencies**: Prefer the standard library. Only approved external dependencies: `github.com/redis/go-redis/v9`, `github.com/alicebob/miniredis/v2`, `testcontainers-go` (optional), and `golangci-lint`.
- **No goroutine leaks**: Every background goroutine must have an explicit shutdown path (`Close()`) verified by tests.
- **Deterministic tests**: Inject `Clock` — never use `time.Sleep` in unit tests.
- **Keep it minimal**: No out-of-scope features (no GCRA, dynamic config UI, or cost-based limiting unless requested).

## Required Verification (AI Self-Test)

Before presenting any phase for manual verification, run and verify all three commands pass with zero errors:

```bash
go vet ./...
golangci-lint run
go test -race ./...
```

Fix all failures before delivery and include the command output in the phase summary.
