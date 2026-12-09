package ratelimit_test

import (
	"context"
	"fmt"
	"time"

	ratelimit "github.com/TKhanhJK/RateLimiter"
	"github.com/TKhanhJK/RateLimiter/internal/clock"
)

// stubLimiter demonstrates the Limiter contract before backend implementations exist.
type stubLimiter struct {
	rate ratelimit.Rate
	used map[string]int
}

func newStubLimiter(rate ratelimit.Rate) *stubLimiter {
	return &stubLimiter{
		rate: rate,
		used: make(map[string]int),
	}
}

func (s *stubLimiter) Allow(ctx context.Context, key string) (ratelimit.Result, error) {
	return s.AllowN(ctx, key, 1)
}

func (s *stubLimiter) AllowN(_ context.Context, key string, n int) (ratelimit.Result, error) {
	if n <= 0 {
		return ratelimit.Result{}, ratelimit.ErrInvalidN
	}
	if s.used[key]+n <= s.rate.Limit {
		s.used[key] += n
		return ratelimit.Result{
			Allowed:    true,
			Remaining:  s.rate.Limit - s.used[key],
			Limit:      s.rate.Limit,
			ResetAfter: s.rate.Window,
		}, nil
	}
	return ratelimit.Result{
		Allowed:    false,
		Remaining:  s.rate.Limit - s.used[key],
		Limit:      s.rate.Limit,
		RetryAfter: s.rate.Window,
		ResetAfter: s.rate.Window,
	}, nil
}

func ExampleLimiter_allow() {
	var lim ratelimit.Limiter = newStubLimiter(ratelimit.PerSecond(2))
	ctx := context.Background()

	for i := 1; i <= 3; i++ {
		res, err := lim.Allow(ctx, "user:42")
		if err != nil {
			// Non-nil error means a backend or input failure, not rate limiting.
			panic(err)
		}
		fmt.Printf("req %d: allowed=%v remaining=%d retryAfter=%v\n",
			i, res.Allowed, res.Remaining, res.RetryAfter)
	}

	// Output:
	// req 1: allowed=true remaining=1 retryAfter=0s
	// req 2: allowed=true remaining=0 retryAfter=0s
	// req 3: allowed=false remaining=0 retryAfter=1s
}

func ExampleLimiter_allowN() {
	var lim ratelimit.Limiter = newStubLimiter(ratelimit.PerMinute(10))
	ctx := context.Background()

	res, err := lim.AllowN(ctx, "api-key:abc", 4)
	if err != nil {
		panic(err)
	}
	fmt.Printf("batch allowed=%v remaining=%d/%d\n", res.Allowed, res.Remaining, res.Limit)

	// Output:
	// batch allowed=true remaining=6/10
}

func ExampleApplyOptions() {
	fc := clock.NewFake(time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC))
	cfg := ratelimit.ApplyOptions(
		ratelimit.WithClock(fc),
		ratelimit.WithKeyTTL(5*time.Minute),
		ratelimit.WithShards(64),
		ratelimit.WithKeyPrefix("api"),
	)

	fmt.Printf("ttl=%v shards=%d prefix=%s now=%s\n",
		cfg.KeyTTL, cfg.Shards, cfg.KeyPrefix, cfg.Clock.Now().Format(time.RFC3339))

	// Output:
	// ttl=5m0s shards=64 prefix=api now=2026-01-01T00:00:00Z
}
