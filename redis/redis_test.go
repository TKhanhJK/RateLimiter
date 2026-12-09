package redis_test

import (
	"context"
	"errors"
	"os"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	ratelimit "github.com/TKhanhJK/RateLimiter"
	"github.com/TKhanhJK/RateLimiter/internal/contracttest"
	rlredis "github.com/TKhanhJK/RateLimiter/redis"
	"github.com/alicebob/miniredis/v2"
	goredis "github.com/redis/go-redis/v9"
)

func newTestMiniRedis(t *testing.T) (*miniredis.Miniredis, *goredis.Client) {
	t.Helper()
	mr := miniredis.RunT(t)
	mr.SetTime(time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC))

	client := goredis.NewClient(&goredis.Options{Addr: mr.Addr()})
	t.Cleanup(func() { _ = client.Close() })
	return mr, client
}

func TestRedisContractSuites(t *testing.T) {
	t.Run("TokenBucket", func(t *testing.T) {
		contracttest.Run(t, func(t *testing.T, rate ratelimit.Rate) (ratelimit.Limiter, func(time.Duration)) {
			mr, client := newTestMiniRedis(t)
			now := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
			lim, err := rlredis.NewTokenBucket(client, rate, ratelimit.WithKeyPrefix("tb"))
			if err != nil {
				t.Fatalf("NewTokenBucket() error = %v", err)
			}
			return lim, func(d time.Duration) {
				now = now.Add(d)
				mr.SetTime(now)
				mr.FastForward(d)
			}
		})
	})

	t.Run("SlidingWindowCounter", func(t *testing.T) {
		contracttest.Run(t, func(t *testing.T, rate ratelimit.Rate) (ratelimit.Limiter, func(time.Duration)) {
			mr, client := newTestMiniRedis(t)
			now := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
			lim, err := rlredis.NewSlidingWindowCounter(client, rate, ratelimit.WithKeyPrefix("sw"))
			if err != nil {
				t.Fatalf("NewSlidingWindowCounter() error = %v", err)
			}
			return lim, func(d time.Duration) {
				now = now.Add(d)
				mr.SetTime(now)
				mr.FastForward(d)
			}
		})
	})
}

func TestRedisKeyFormatTTLAndErrors(t *testing.T) {
	if _, err := rlredis.NewTokenBucket(nil, ratelimit.PerSecond(5)); !errors.Is(err, rlredis.ErrNilClient) {
		t.Fatalf("NewTokenBucket(nil) error = %v, want ErrNilClient", err)
	}
	if _, err := rlredis.NewSlidingWindowCounter(nil, ratelimit.PerSecond(5)); !errors.Is(err, rlredis.ErrNilClient) {
		t.Fatalf("NewSlidingWindowCounter(nil) error = %v, want ErrNilClient", err)
	}

	mr, client := newTestMiniRedis(t)
	if _, err := rlredis.NewTokenBucket(client, ratelimit.Rate{}); !errors.Is(err, ratelimit.ErrInvalidRate) {
		t.Fatalf("NewTokenBucket(invalid) error = %v, want ErrInvalidRate", err)
	}
	if _, err := rlredis.NewSlidingWindowCounter(client, ratelimit.Rate{}); !errors.Is(err, ratelimit.ErrInvalidRate) {
		t.Fatalf("NewSlidingWindowCounter(invalid) error = %v, want ErrInvalidRate", err)
	}

	tb, err := rlredis.NewTokenBucket(client, ratelimit.PerSecond(5),
		ratelimit.WithKeyPrefix("api"),
		ratelimit.WithKeyTTL(30*time.Second),
	)
	if err != nil {
		t.Fatalf("NewTokenBucket() error = %v", err)
	}
	sw, err := rlredis.NewSlidingWindowCounter(client, ratelimit.PerSecond(5),
		ratelimit.WithKeyPrefix("api-sw"),
		ratelimit.WithKeyTTL(30*time.Second),
	)
	if err != nil {
		t.Fatalf("NewSlidingWindowCounter() error = %v", err)
	}

	ctx := context.Background()
	if res, err := tb.Allow(ctx, "user:1"); err != nil || !res.Allowed {
		t.Fatalf("tb.Allow() = %+v, %v", res, err)
	}
	if res, err := sw.Allow(ctx, "user:1"); err != nil || !res.Allowed {
		t.Fatalf("sw.Allow() = %+v, %v", res, err)
	}

	if ttl := mr.TTL("rl:api:user:1"); ttl <= 0 {
		t.Errorf("expected positive TTL on rl:api:user:1, got %v", ttl)
	}
	if ttl := mr.TTL("rl:api-sw:user:1"); ttl <= 0 {
		t.Errorf("expected positive TTL on rl:api-sw:user:1, got %v", ttl)
	}

	// Simulate Redis backend outage -> must return a non-nil error.
	mr.Close()
	if _, err := tb.Allow(ctx, "user:1"); err == nil {
		t.Fatal("expected error from TokenBucket after Redis closed")
	}
	if _, err := sw.Allow(ctx, "user:1"); err == nil {
		t.Fatal("expected error from SlidingWindowCounter after Redis closed")
	}
}

func TestRedisConcurrentMultiClient(t *testing.T) {
	const (
		numClients = 4
		perClient  = 50
		limit      = 25
	)
	rate := ratelimit.PerMinute(limit)

	algorithms := []struct {
		name string
		new  func(c goredis.UniversalClient) (ratelimit.Limiter, error)
	}{
		{
			name: "TokenBucket",
			new: func(c goredis.UniversalClient) (ratelimit.Limiter, error) {
				return rlredis.NewTokenBucket(c, rate, ratelimit.WithKeyPrefix("conc-tb"))
			},
		},
		{
			name: "SlidingWindowCounter",
			new: func(c goredis.UniversalClient) (ratelimit.Limiter, error) {
				return rlredis.NewSlidingWindowCounter(c, rate, ratelimit.WithKeyPrefix("conc-sw"))
			},
		},
	}

	for _, algo := range algorithms {
		t.Run(algo.name, func(t *testing.T) {
			mr := miniredis.RunT(t)
			mr.SetTime(time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC))

			limiters := make([]ratelimit.Limiter, numClients)
			for i := range numClients {
				c := goredis.NewClient(&goredis.Options{Addr: mr.Addr()})
				t.Cleanup(func() { _ = c.Close() })
				l, err := algo.new(c)
				if err != nil {
					t.Fatalf("new limiter %d error = %v", i, err)
				}
				limiters[i] = l
			}

			ctx := context.Background()
			ready := make(chan struct{})
			var wg sync.WaitGroup
			var allowed atomic.Int64

			for i := range numClients {
				lim := limiters[i]
				for range perClient {
					wg.Add(1)
					go func() {
						defer wg.Done()
						<-ready
						res, err := lim.Allow(ctx, "shared-key")
						if err != nil {
							t.Errorf("Allow() error: %v", err)
							return
						}
						if res.Allowed {
							allowed.Add(1)
						}
					}()
				}
			}

			close(ready)
			wg.Wait()

			if got := allowed.Load(); got != limit {
				t.Fatalf("allowed = %d, want exactly %d", got, limit)
			}
		})
	}
}

// TestRealRedisIntegration verifies both Lua limiters against a live Redis server
// when REDIS_ADDR is set (e.g., via `docker compose up -d redis`).
func TestRealRedisIntegration(t *testing.T) {
	addr := os.Getenv("REDIS_ADDR")
	if addr == "" {
		t.Skip("REDIS_ADDR not set; start Redis (e.g. docker compose up -d redis) and set REDIS_ADDR=localhost:6379 to run")
	}

	client := goredis.NewClient(&goredis.Options{Addr: addr})
	defer func() { _ = client.Close() }()

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	if err := client.Ping(ctx).Err(); err != nil {
		t.Fatalf("ping Redis at %s failed: %v", addr, err)
	}

	prefix := "integ-" + time.Now().Format("150405.000000")
	rate := ratelimit.PerMinute(5)

	for _, tc := range []struct {
		name string
		new  func() (ratelimit.Limiter, error)
	}{
		{"TokenBucket", func() (ratelimit.Limiter, error) {
			return rlredis.NewTokenBucket(client, rate, ratelimit.WithKeyPrefix(prefix+"-tb"))
		}},
		{"SlidingWindowCounter", func() (ratelimit.Limiter, error) {
			return rlredis.NewSlidingWindowCounter(client, rate, ratelimit.WithKeyPrefix(prefix+"-sw"))
		}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			lim, err := tc.new()
			if err != nil {
				t.Fatalf("new limiter error = %v", err)
			}
			for i := range 5 {
				res, err := lim.Allow(ctx, "live-key")
				if err != nil || !res.Allowed {
					t.Fatalf("req %d = %+v, %v; want Allowed=true", i+1, res, err)
				}
			}
			res, err := lim.Allow(ctx, "live-key")
			if err != nil || res.Allowed {
				t.Fatalf("6th req = %+v, %v; want Allowed=false", res, err)
			}
		})
	}
}
