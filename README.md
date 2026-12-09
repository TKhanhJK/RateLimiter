# ratelimit

![Live Dashboard Demo](docs/demo.gif)
<!-- Replace docs/demo.gif with a 30-60s screen recording of `examples/dashboard` -->

A clean, production-quality rate limiting library in Go (1.22+) featuring **Token Bucket** and **Sliding Window Counter** algorithms, **sharded in-memory** and **atomic Redis Lua** backends, and a standard **`net/http` middleware**.

## Features

- **Two production algorithms**:
  - **Token Bucket** (lazy refill, configurable burst, zero background refill goroutines).
  - **Sliding Window Counter** (weighted previous/current window estimate — prevents Fixed Window's 2× boundary burst in O(1) memory).
  - **Fixed Window** included as a baseline for comparative tests and benchmarks.
- **Two storage backends**:
  - **In-memory (`memory`)**: 32-shard map with per-shard `sync.Mutex`, zero-allocation FNV-1a hashing, lazy + periodic TTL eviction, and leak-free `Close()`.
  - **Redis (`redis`)**: `go-redis/v9` with `//go:embed` Lua scripts (`EVALSHA`), single round-trip atomicity, and Redis server `TIME` (immune to app clock skew).
- **Standard `net/http` middleware (`middleware`)**:
  - Custom `KeyFunc` (defaults to `RemoteAddr`; trusts `X-Forwarded-For` only from configured trusted proxy CIDRs/IPs using rightmost-untrusted IP selection).
  - Standard `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`, and `Retry-After` headers on `429 Too Many Requests`.
  - Configurable `FailOpen` (default) / `FailClosed`, skip paths (`/healthz`), and custom rejection handler.
- **Deterministic & race-tested**: Injected `Clock` interface (zero `time.Sleep` in unit tests), shared contract test suite across all implementations, and 1,000-goroutine concurrency tests under `go test -race`.

## Installation

```bash
go get github.com/TKhanhJK/RateLimiter
```

## Quick Start

### In-Memory Token Bucket

```go
package main

import (
	"context"
	"fmt"
	"log"
	"time"

	"github.com/TKhanhJK/RateLimiter"
	"github.com/TKhanhJK/RateLimiter/memory"
)

func main() {
	lim, err := memory.NewTokenBucket(
		ratelimit.Rate{Limit: 10, Window: time.Second, Burst: 20},
		ratelimit.WithShards(32),
	)
	if err != nil {
		log.Fatal(err)
	}
	defer lim.Close()

	res, err := lim.Allow(context.Background(), "user:42")
	if err != nil {
		log.Fatal(err) // Backend or input error (not rate-limiting)
	}
	fmt.Printf("allowed=%v remaining=%d retryAfter=%v\n", res.Allowed, res.Remaining, res.RetryAfter)
}
```

### Distributed Redis Sliding Window Counter

```go
client := goredis.NewClient(&goredis.Options{Addr: "localhost:6379"})
defer client.Close()

lim, err := rlredis.NewSlidingWindowCounter(
	client,
	ratelimit.PerMinute(100),
	ratelimit.WithKeyPrefix("api"),
)
```

### `net/http` Middleware

```go
mw := middleware.New(
	lim,
	middleware.WithTrustedProxies("10.0.0.0/8", "127.0.0.1"),
	middleware.WithSkipPaths("/healthz"),
	middleware.WithFailOpen(), // default; use WithFailClosed() for auth/payment routes
)

mux := http.NewServeMux()
mux.HandleFunc("/api/items", itemsHandler)
http.ListenAndServe(":8080", mw(mux))
```

## Algorithm Comparison

| Algorithm | Memory / Key | Allows Burst? | Boundary Burst Risk | Best For |
| --- | --- | --- | --- | --- |
| **Token Bucket** | O(1) (`tokens`, `lastRefill`) | Yes (up to `Burst`) | No (bounded by `Burst`) | User-facing APIs that tolerate short spikes |
| **Sliding Window Counter** | O(1) (`win`, `curr`, `prev`) | No (smooth window) | Mitigated (weighted prev window) | Strict per-window quotas without 2× edge spikes |
| **Fixed Window** *(baseline)* | O(1) (`win`, `count`) | No | **High** (up to 2× limit at boundary) | Baseline testing & benchmarks only |

## Benchmark Results

Measured on `13th Gen Intel(R) Core(TM) i7-13650HX` (20 logical CPUs, `windows/amd64`, Go `1.27.4`, 32 shards). See [benchmarks/RESULTS.md](benchmarks/RESULTS.md) for the full 36-case matrix.

| Algorithm | 1 Key (Serial) | 1,000 Keys (Parallel) | 100,000 Keys (Parallel) | Allocs / op |
| --- | ---: | ---: | ---: | ---: |
| **FixedWindow** *(baseline)* | 163.8 ns/op (6.1M ops/s) | 34.40 ns/op (**29.1M ops/s**) | 38.91 ns/op (**25.7M ops/s**) | `0 B / 0 allocs` |
| **TokenBucket** | 101.4 ns/op (9.9M ops/s) | 34.45 ns/op (**29.0M ops/s**) | 40.87 ns/op (**24.5M ops/s**) | `0 B / 0 allocs` |
| **SlidingWindowCounter** | 165.9 ns/op (6.0M ops/s) | 35.15 ns/op (**28.4M ops/s**) | 41.21 ns/op (**24.3M ops/s**) | `0 B / 0 allocs` |

## Live Demos

### 1. Side-by-Side Dashboard (In-Memory)
```bash
go run ./examples/dashboard
# Open http://localhost:8080
```
Features real-time Chart.js graphs fed by Server-Sent Events (`/events`) with **Send 1**, **Burst 50**, and **Sustained attack** controls.

### 2. Dashboard + Redis (Docker Compose)
```bash
docker compose up --build
# Open http://localhost:8080
```

### 3. Cluster Mode: 3 App Instances + Nginx + Shared Redis
```bash
docker compose --profile cluster up --build
# Open http://localhost:8081 — proves rate limits hold cluster-wide
```

### 4. Tiered API Demo (Anonymous 10/min, Free 60/min, Pro 600/min)
```bash
go run ./examples/api-tiers
# curl -i http://localhost:8081/api/data
# curl -i -H "X-API-Key: free-alice" http://localhost:8081/api/data
# curl -i -H "X-API-Key: pro-bob" http://localhost:8081/api/data
```

## Architecture & Design Decisions

See [docs/design.md](docs/design.md) for the full design specification and all 5 Architecture Decision Records (ADRs).
