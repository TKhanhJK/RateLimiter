# Rate Limiter Design Document

## 1. Overview

`ratelimit` is a lightweight, idiomatic Go (1.22+) rate limiting library supporting two production algorithms (**Token Bucket** and **Sliding Window Counter**), two storage backends (**sharded in-memory** and **distributed Redis**), and a standard `net/http` middleware.

## 2. Requirements

### Functional Requirements
- Expose a unified `Limiter` interface supporting `Allow(ctx, key)` and `AllowN(ctx, key, n)`.
- Return a structured `Result` containing `Allowed`, `Remaining`, `Limit`, `RetryAfter`, and `ResetAfter`.
- Treat rate-limited requests as normal outcomes (`Allowed: false, err: nil`); return a non-nil `error` only on backend/infrastructure failures.
- Support two primary algorithms:
  - **Token Bucket** (lazy refill on access; no background refill goroutine).
  - **Sliding Window Counter** (weighted estimate of previous and current windows).
  - *(Baseline only)* **Fixed Window** for comparative tests and benchmarks.
- Support two backends:
  - **In-memory**: sharded map with per-shard `sync.Mutex`, TTL expiration cleanup, and explicit `Close()` to stop background cleanup goroutines without leaks.
  - **Redis**: `go-redis/v9` with embedded Lua scripts for single-round-trip atomicity and Redis `TIME` to avoid clock skew across app instances.
- Provide `net/http` middleware with configurable `KeyFunc`, trusted proxy handling for `X-Forwarded-For`, standard `429 Too Many Requests` + rate limit headers, skip paths, and configurable fail-open/fail-closed behavior.

### Non-Functional Requirements
- **Concurrency safety**: Safe for thousands of concurrent goroutines on the same key (`go test -race ./...` clean).
- **No resource leaks**: Bounded memory via key TTL cleanup; deterministic goroutine shutdown via `Close()`.
- **Testability**: Injected `Clock` interface so unit tests are deterministic and never rely on `time.Sleep`.
- **Performance**: Sub-microsecond in-memory checks; single Redis round-trip per check.

## 3. Non-Goals (Out of Scope)

- **GCRA** (Generic Cell Rate Algorithm) — may be considered later, not part of initial scope.
- **Dynamic configuration UI / control plane** — limits are configured in code.
- **Dynamic cost-based limiting** beyond static `AllowN(ctx, key, n)`.

## 4. Public API

```go
// Rate defines Limit requests per Window, with optional Burst capacity.
// When Burst is 0, algorithms that support burst default to Limit.
type Rate struct {
    Limit  int
    Window time.Duration
    Burst  int
}

// Helper constructors: PerSecond(n), PerMinute(n), PerHour(n).

// Result describes the outcome of a rate limit check.
type Result struct {
    Allowed    bool
    Remaining  int
    Limit      int
    RetryAfter time.Duration // 0 when Allowed is true
    ResetAfter time.Duration // time until full reset
}

// Limiter checks whether requests for a key are within the configured limit.
// Being rate-limited returns Result{Allowed: false}, nil.
// Backend or input failures return a non-nil error.
type Limiter interface {
    Allow(ctx context.Context, key string) (Result, error)
    AllowN(ctx context.Context, key string, n int) (Result, error)
}

// Clock provides the current time for deterministic testing.
type Clock interface {
    Now() time.Time
}
```

### Functional Options
All constructors accept `...Option` applied via `ApplyOptions(opts...)`:
- `WithClock(c Clock)` — inject a custom clock (defaults to system clock).
- `WithKeyTTL(ttl time.Duration)` — expiration duration for idle keys.
- `WithCleanupInterval(d time.Duration)` — background sweep interval for in-memory stores.
- `WithShards(n int)` — shard count for in-memory stores.
- `WithKeyPrefix(prefix string)` — namespace prefix for Redis keys (`rl:{prefix}:{key}`).

### Sentinel Errors
- `ErrInvalidRate` — non-positive `Limit`/`Window` or negative `Burst`.
- `ErrInvalidN` — `AllowN` called with `n <= 0`.
- `ErrClosed` — operation attempted on a closed limiter.

## 5. Architecture & Storage Strategy

- **Pair-specific implementations**: Each `(algorithm × backend)` pair (`memory.TokenBucket`, `memory.SlidingWindowCounter`, `redis.TokenBucket`, `redis.SlidingWindowCounter`) is its own concrete type implementing `Limiter`.
- **Shared contract tests**: A single contract test suite verifies behavioral invariants across every `Limiter` implementation.
- **Redis key format**: `rl:{prefix}:{key}` with TTL attached atomically inside Lua.

### In-Memory Concurrency & Lifecycle (`memory/`)
- **Sharded map**: Keys are hashed with zero-allocation FNV-1a 32-bit across `N` shards (default `32`, configurable via `WithShards`). Each shard owns a `map[string]*entry[T]` guarded by its own `sync.Mutex`, minimizing contention across distinct keys.
- **Expiration & cleanup**: Every entry tracks `expiresAt = now + keyTTL`. Expired entries are reset lazily on access and evicted periodically by a single background goroutine ticking every `CleanupInterval` (default `1m`).
- **Shutdown (`Close()`)**: Calling `Close()` marks the store closed (via `atomic.Bool`), closes `stopCh` once (`sync.Once`), and blocks on `<-doneCh` until the cleanup goroutine has exited—guaranteeing zero goroutine leaks. Subsequent calls to `Allow`/`AllowN` return `ErrClosed`.

### Algorithms
- **Token Bucket (lazy refill)**:
  - Per-key state: `tokens float64`, `lastRefill time.Time`.
  - On access: `tokens = min(burst, tokens + elapsed * ratePerSec)` (only when `elapsed > 0`).
  - Uses a small floating-point epsilon (`1e-9`) at the comparison boundary so non-terminating refill rates (e.g. `3 req/s` or `10 req/3s`) do not spuriously reject at exact multiples.
  - If `tokens + eps >= n`: allow, `tokens = max(0, tokens - n)`.
  - Otherwise: reject, `retryAfter = ceil((n - tokens) / ratePerSec)` (0 if `n > burst`).
- **Fixed Window (baseline)**:
  - Per-key state: `windowStart time.Time`, `count int`.
  - Window aligned via `now.Truncate(rate.Window)`. Resets `count = 0` when entering a new window.
  - Allows if `count + n <= limit`; otherwise rejects with `retryAfter = resetAfter`.
- **Sliding Window Counter**:
  - Per-key state: `windowStart time.Time`, `currCount int`, `prevCount int`.
  - On window advance: if 1 window elapsed, `prevCount = currCount, currCount = 0`; if 2+ windows elapsed, both reset to `0`.
  - Weighted estimate: `estimate = prevCount * (1 - elapsed/window) + currCount`.
  - Allows if `estimate + n <= limit + eps`; otherwise computes exact `retryAfter` based on `prevCount` decay (within current window or into next window if `currCount + n > limit`).

## 6. HTTP Middleware (Sketch — Finalized in Phase 6)

- **Key extraction**: Custom `KeyFunc`; defaults to `r.RemoteAddr`. `X-Forwarded-For` is only trusted when explicit trusted proxy CIDRs/IPs are configured.
- **Headers**: `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`, and `Retry-After` on `429 Too Many Requests`.
- **Failure policy**: Fail-open by default (prioritize availability); configurable to fail-closed.
- **Skip paths**: Allow bypassing endpoints such as `/healthz`.

## 7. Testing & Benchmarking Plan

| Category | Scope | Tooling |
| --- | --- | --- |
| Unit tests | Edge cases with deterministic fake clock | `go test -race` |
| Contract tests | Shared suite across all `Limiter` implementations | `go test -race` |
| Concurrency tests | 1,000 goroutines competing on one key | `go test -race` |
| Redis integration | Multi-client atomic checks | `miniredis` + real Redis (Docker/testcontainers) |
| Benchmarks | 1 / 1,000 / 100,000 keys at multiple parallelism levels | `go test -bench -benchmem` |

## 8. Architecture Decision Records (ADRs)

*(Detailed context, decision, and trade-offs will be filled in as each component is implemented and finalized in Phase 9.)*

- **ADR-001**: Why Token Bucket and Sliding Window Counter (and not Sliding Window Log).
- **ADR-002**: Why `(algorithm × backend)` implementations instead of an abstract `Store` interface.
- **ADR-003**: Why Redis Lua scripts instead of `WATCH`/`MULTI` transactions.
- **ADR-004**: Why Redis `TIME` instead of application server clocks.
- **ADR-005**: Why fail-open by default in HTTP middleware.
