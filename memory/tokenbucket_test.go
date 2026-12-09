package memory_test

import (
	"context"
	"errors"
	"testing"
	"time"

	ratelimit "github.com/TKhanhJK/RateLimiter"
	"github.com/TKhanhJK/RateLimiter/internal/clock"
	"github.com/TKhanhJK/RateLimiter/memory"
)

func TestTokenBucketInitialBurst(t *testing.T) {
	fc := clock.NewFake(time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC))

	// Refill 5 req/s, burst capacity 10.
	rate := ratelimit.Rate{Limit: 5, Window: time.Second, Burst: 10}
	tb, err := memory.NewTokenBucket(rate, ratelimit.WithClock(fc))
	if err != nil {
		t.Fatalf("NewTokenBucket() error = %v", err)
	}
	defer func() { _ = tb.Close() }()

	ctx := context.Background()

	// All 10 burst requests succeed immediately at t=0.
	for i := range 10 {
		res, err := tb.Allow(ctx, "user:burst")
		if err != nil {
			t.Fatalf("req %d unexpected error: %v", i+1, err)
		}
		if !res.Allowed {
			t.Fatalf("req %d expected Allowed=true", i+1)
		}
		if want := 9 - i; res.Remaining != want {
			t.Errorf("req %d Remaining = %d, want %d", i+1, res.Remaining, want)
		}
		if res.Limit != 10 {
			t.Errorf("req %d Limit = %d, want 10", i+1, res.Limit)
		}
		if res.RetryAfter != 0 {
			t.Errorf("req %d RetryAfter = %v, want 0", i+1, res.RetryAfter)
		}
	}

	// 11th request at t=0 is rejected; 1 token takes 200ms at 5 req/s, full refill takes 2s.
	res, err := tb.Allow(ctx, "user:burst")
	if err != nil {
		t.Fatalf("11th req unexpected error: %v", err)
	}
	if res.Allowed {
		t.Fatal("11th req expected Allowed=false")
	}
	if res.Remaining != 0 {
		t.Errorf("11th req Remaining = %d, want 0", res.Remaining)
	}
	if res.RetryAfter != 200*time.Millisecond {
		t.Errorf("11th req RetryAfter = %v, want 200ms", res.RetryAfter)
	}
	if res.ResetAfter != 2*time.Second {
		t.Errorf("11th req ResetAfter = %v, want 2s", res.ResetAfter)
	}
}

func TestTokenBucketIdleThenRefill(t *testing.T) {
	fc := clock.NewFake(time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC))

	// 10 req/s, burst 10.
	tb, err := memory.NewTokenBucket(ratelimit.PerSecond(10), ratelimit.WithClock(fc))
	if err != nil {
		t.Fatalf("NewTokenBucket() error = %v", err)
	}
	defer func() { _ = tb.Close() }()

	ctx := context.Background()

	// Drain all 10 tokens.
	res, err := tb.AllowN(ctx, "user:idle", 10)
	if err != nil || !res.Allowed || res.Remaining != 0 {
		t.Fatalf("drain AllowN(10) = %+v, %v", res, err)
	}

	// Idle 350ms -> 3.5 tokens refilled (3 whole tokens available).
	fc.Advance(350 * time.Millisecond)
	res, err = tb.AllowN(ctx, "user:idle", 3)
	if err != nil || !res.Allowed || res.Remaining != 0 {
		t.Fatalf("after 350ms AllowN(3) = %+v, %v; want Allowed=true Remaining=0", res, err)
	}

	// Idle a long time (10 minutes) -> refilled but strictly capped at burst (10).
	fc.Advance(10 * time.Minute)
	res, err = tb.Allow(ctx, "user:idle")
	if err != nil || !res.Allowed || res.Remaining != 9 {
		t.Fatalf("after long idle Allow = %+v, %v; want Allowed=true Remaining=9", res, err)
	}
}

func TestTokenBucketExactBoundary(t *testing.T) {
	fc := clock.NewFake(time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC))

	// 4 req/s -> 1 token every 250ms.
	tb, err := memory.NewTokenBucket(ratelimit.PerSecond(4), ratelimit.WithClock(fc))
	if err != nil {
		t.Fatalf("NewTokenBucket() error = %v", err)
	}
	defer func() { _ = tb.Close() }()

	ctx := context.Background()

	// Empty the bucket.
	if res, err := tb.AllowN(ctx, "k", 4); err != nil || !res.Allowed {
		t.Fatalf("initial drain failed: %+v, %v", res, err)
	}

	// Rejected with exact RetryAfter = 250ms.
	res, err := tb.Allow(ctx, "k")
	if err != nil || res.Allowed || res.RetryAfter != 250*time.Millisecond {
		t.Fatalf("rejected = %+v, %v; want RetryAfter=250ms", res, err)
	}

	// 1ms before RetryAfter: still rejected.
	fc.Advance(249 * time.Millisecond)
	res, err = tb.Allow(ctx, "k")
	if err != nil || res.Allowed || res.RetryAfter != time.Millisecond {
		t.Fatalf("1ms before boundary = %+v, %v; want Allowed=false RetryAfter=1ms", res, err)
	}

	// At exact RetryAfter boundary: allowed!
	fc.Advance(time.Millisecond)
	res, err = tb.Allow(ctx, "k")
	if err != nil || !res.Allowed || res.Remaining != 0 {
		t.Fatalf("at exact boundary = %+v, %v; want Allowed=true Remaining=0", res, err)
	}
}

func TestTokenBucketFloatPrecisionAtLimit(t *testing.T) {
	t.Run("ThreePerSecondRepeatedOneThirdSteps", func(t *testing.T) {
		fc := clock.NewFake(time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC))

		// 3 req/s -> non-terminating refill period (333.333...ms per token).
		tb, err := memory.NewTokenBucket(ratelimit.PerSecond(3), ratelimit.WithClock(fc))
		if err != nil {
			t.Fatalf("NewTokenBucket() error = %v", err)
		}
		defer func() { _ = tb.Close() }()

		ctx := context.Background()
		if res, err := tb.AllowN(ctx, "k", 3); err != nil || !res.Allowed {
			t.Fatalf("drain failed: %+v, %v", res, err)
		}

		// Repeatedly wait the reported RetryAfter and verify the retry ALWAYS succeeds.
		for i := range 30 {
			rej, err := tb.Allow(ctx, "k")
			if err != nil {
				t.Fatalf("iter %d unexpected error: %v", i, err)
			}
			if rej.Allowed {
				t.Fatalf("iter %d expected rejection before advancing clock", i)
			}
			if rej.RetryAfter <= 0 {
				t.Fatalf("iter %d expected positive RetryAfter, got %v", i, rej.RetryAfter)
			}

			fc.Advance(rej.RetryAfter)
			ok, err := tb.Allow(ctx, "k")
			if err != nil {
				t.Fatalf("iter %d retry unexpected error: %v", i, err)
			}
			if !ok.Allowed {
				t.Fatalf("iter %d retry after RetryAfter (%v) was rejected: %+v", i, rej.RetryAfter, ok)
			}
		}
	})

	t.Run("TenPerThreeSecondsExactMultiple", func(t *testing.T) {
		fc := clock.NewFake(time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC))

		// 10/3 req/s -> 300ms per token, rps = 3.3333333333333335 in float64.
		rate := ratelimit.Rate{Limit: 10, Window: 3 * time.Second, Burst: 10}
		tb, err := memory.NewTokenBucket(rate, ratelimit.WithClock(fc))
		if err != nil {
			t.Fatalf("NewTokenBucket() error = %v", err)
		}
		defer func() { _ = tb.Close() }()

		ctx := context.Background()
		if res, err := tb.AllowN(ctx, "k", 10); err != nil || !res.Allowed {
			t.Fatalf("drain failed: %+v, %v", res, err)
		}

		// Advancing 300ms ten times should yield 1 token each time without float drift rejections.
		for i := range 10 {
			fc.Advance(300 * time.Millisecond)
			res, err := tb.Allow(ctx, "k")
			if err != nil || !res.Allowed {
				t.Fatalf("step %d after 300ms = %+v, %v; want Allowed=true", i+1, res, err)
			}
		}
	})
}

func TestTokenBucketAllowN(t *testing.T) {
	fc := clock.NewFake(time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC))
	tb, err := memory.NewTokenBucket(ratelimit.PerSecond(5), ratelimit.WithClock(fc))
	if err != nil {
		t.Fatalf("NewTokenBucket() error = %v", err)
	}
	defer func() { _ = tb.Close() }()

	ctx := context.Background()

	if _, err := tb.AllowN(ctx, "k", 0); !errors.Is(err, ratelimit.ErrInvalidN) {
		t.Fatalf("AllowN(0) error = %v, want ErrInvalidN", err)
	}
	if _, err := tb.AllowN(ctx, "k", -1); !errors.Is(err, ratelimit.ErrInvalidN) {
		t.Fatalf("AllowN(-1) error = %v, want ErrInvalidN", err)
	}

	// Consume 3 of 5.
	res, err := tb.AllowN(ctx, "k", 3)
	if err != nil || !res.Allowed || res.Remaining != 2 {
		t.Fatalf("AllowN(3) = %+v, %v; want Allowed=true Remaining=2", res, err)
	}

	// Asking for 4 when 2 remain -> rejected, needs 2 more tokens = 400ms at 5/s.
	res, err = tb.AllowN(ctx, "k", 4)
	if err != nil || res.Allowed || res.Remaining != 2 || res.RetryAfter != 400*time.Millisecond {
		t.Fatalf("AllowN(4) = %+v, %v; want Allowed=false Remaining=2 RetryAfter=400ms", res, err)
	}

	// Asking for n > burst -> rejected with RetryAfter == 0.
	res, err = tb.AllowN(ctx, "k", 6)
	if err != nil || res.Allowed || res.RetryAfter != 0 {
		t.Fatalf("AllowN(6) = %+v, %v; want Allowed=false RetryAfter=0", res, err)
	}

	// Wait 400ms -> 2 + 2 = 4 tokens available, AllowN(4) succeeds.
	fc.Advance(400 * time.Millisecond)
	res, err = tb.AllowN(ctx, "k", 4)
	if err != nil || !res.Allowed || res.Remaining != 0 {
		t.Fatalf("after 400ms AllowN(4) = %+v, %v; want Allowed=true Remaining=0", res, err)
	}
}

func TestTokenBucketKeyIsolationAndTTLExpiry(t *testing.T) {
	fc := clock.NewFake(time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC))
	tb, err := memory.NewTokenBucket(
		ratelimit.PerMinute(2),
		ratelimit.WithClock(fc),
		ratelimit.WithKeyTTL(5*time.Second),
	)
	if err != nil {
		t.Fatalf("NewTokenBucket() error = %v", err)
	}
	defer func() { _ = tb.Close() }()

	ctx := context.Background()

	// Exhaust key A.
	if res, err := tb.AllowN(ctx, "a", 2); err != nil || !res.Allowed {
		t.Fatalf("key a drain failed: %+v, %v", res, err)
	}
	if res, err := tb.Allow(ctx, "a"); err != nil || res.Allowed {
		t.Fatalf("key a should be rejected: %+v, %v", res, err)
	}

	// Key B is completely unaffected.
	if res, err := tb.Allow(ctx, "b"); err != nil || !res.Allowed || res.Remaining != 1 {
		t.Fatalf("key b = %+v, %v; want Allowed=true Remaining=1", res, err)
	}

	// After KeyTTL (5s), key A is lazily reset to a full bucket even though 1m window hasn't elapsed.
	fc.Advance(5 * time.Second)
	res, err := tb.Allow(ctx, "a")
	if err != nil || !res.Allowed || res.Remaining != 1 {
		t.Fatalf("key a after TTL = %+v, %v; want Allowed=true Remaining=1", res, err)
	}
}

func TestTokenBucketErrorsAndClose(t *testing.T) {
	if _, err := memory.NewTokenBucket(ratelimit.Rate{Limit: -1, Window: time.Second}); !errors.Is(err, ratelimit.ErrInvalidRate) {
		t.Fatalf("NewTokenBucket(invalid) error = %v, want ErrInvalidRate", err)
	}

	fc := clock.NewFake(time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC))
	tb, err := memory.NewTokenBucket(ratelimit.PerSecond(2), ratelimit.WithClock(fc))
	if err != nil {
		t.Fatalf("NewTokenBucket() error = %v", err)
	}

	canceledCtx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := tb.Allow(canceledCtx, "k"); !errors.Is(err, context.Canceled) {
		t.Fatalf("Allow(canceled) error = %v, want context.Canceled", err)
	}

	if err := tb.Close(); err != nil {
		t.Fatalf("Close() error = %v", err)
	}
	if err := tb.Close(); err != nil {
		t.Fatalf("second Close() error = %v", err)
	}
	if _, err := tb.Allow(context.Background(), "k"); !errors.Is(err, ratelimit.ErrClosed) {
		t.Fatalf("Allow after Close() error = %v, want ErrClosed", err)
	}
}
