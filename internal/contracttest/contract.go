// Package contracttest provides a shared behavioral test suite that every
// ratelimit.Limiter implementation must satisfy.
package contracttest

import (
	"context"
	"errors"
	"testing"
	"time"

	ratelimit "github.com/TKhanhJK/RateLimiter"
)

// Factory creates a Limiter configured with rate, plus an optional advance function
// that moves the limiter's time source forward by d, and a cleanup callback.
type Factory func(t *testing.T, rate ratelimit.Rate) (lim ratelimit.Limiter, advance func(d time.Duration))

// Run executes the shared Limiter contract tests against factory.
func Run(t *testing.T, factory Factory) {
	t.Helper()

	t.Run("AllowUntilLimitThenReject", func(t *testing.T) {
		lim, _ := factory(t, ratelimit.PerSecond(5))
		ctx := context.Background()

		for i := range 5 {
			res, err := lim.Allow(ctx, "key-1")
			if err != nil {
				t.Fatalf("req %d unexpected error: %v", i+1, err)
			}
			if !res.Allowed {
				t.Fatalf("req %d expected Allowed=true, got %+v", i+1, res)
			}
			if res.Limit != 5 {
				t.Errorf("req %d Limit = %d, want 5", i+1, res.Limit)
			}
			if res.RetryAfter != 0 {
				t.Errorf("req %d RetryAfter = %v, want 0", i+1, res.RetryAfter)
			}
		}

		rej, err := lim.Allow(ctx, "key-1")
		if err != nil {
			t.Fatalf("rejected req must not return error, got %v", err)
		}
		if rej.Allowed {
			t.Fatalf("6th req expected Allowed=false, got %+v", rej)
		}
		if rej.Remaining != 0 {
			t.Errorf("rejected Remaining = %d, want 0", rej.Remaining)
		}
		if rej.RetryAfter <= 0 {
			t.Errorf("rejected RetryAfter = %v, want > 0", rej.RetryAfter)
		}
	})

	t.Run("AllowNValidationAndQuotaPreservation", func(t *testing.T) {
		lim, _ := factory(t, ratelimit.PerSecond(5))
		ctx := context.Background()

		if _, err := lim.AllowN(ctx, "key-n", 0); !errors.Is(err, ratelimit.ErrInvalidN) {
			t.Fatalf("AllowN(0) error = %v, want ErrInvalidN", err)
		}
		if _, err := lim.AllowN(ctx, "key-n", -3); !errors.Is(err, ratelimit.ErrInvalidN) {
			t.Fatalf("AllowN(-3) error = %v, want ErrInvalidN", err)
		}

		res, err := lim.AllowN(ctx, "key-n", 3)
		if err != nil || !res.Allowed || res.Remaining != 2 {
			t.Fatalf("AllowN(3) = %+v, %v; want Allowed=true Remaining=2", res, err)
		}

		// Requesting 3 when only 2 remain must be rejected without consuming the 2.
		res, err = lim.AllowN(ctx, "key-n", 3)
		if err != nil || res.Allowed {
			t.Fatalf("AllowN(3) with 2 left = %+v, %v; want Allowed=false", res, err)
		}

		// Requesting more than total limit must be rejected cleanly without error.
		res, err = lim.AllowN(ctx, "key-n", 10)
		if err != nil || res.Allowed {
			t.Fatalf("AllowN(10) = %+v, %v; want Allowed=false", res, err)
		}

		// The 2 remaining units must still be available.
		res, err = lim.AllowN(ctx, "key-n", 2)
		if err != nil || !res.Allowed || res.Remaining != 0 {
			t.Fatalf("AllowN(2) = %+v, %v; want Allowed=true Remaining=0", res, err)
		}
	})

	t.Run("KeyIsolation", func(t *testing.T) {
		lim, _ := factory(t, ratelimit.PerSecond(2))
		ctx := context.Background()

		if res, err := lim.AllowN(ctx, "alpha", 2); err != nil || !res.Allowed {
			t.Fatalf("alpha drain failed: %+v, %v", res, err)
		}
		if res, err := lim.Allow(ctx, "alpha"); err != nil || res.Allowed {
			t.Fatalf("alpha should be blocked: %+v, %v", res, err)
		}
		if res, err := lim.Allow(ctx, "beta"); err != nil || !res.Allowed {
			t.Fatalf("beta should be allowed: %+v, %v", res, err)
		}
	})

	t.Run("ContextCanceled", func(t *testing.T) {
		lim, _ := factory(t, ratelimit.PerSecond(5))
		ctx, cancel := context.WithCancel(context.Background())
		cancel()

		if _, err := lim.Allow(ctx, "key-cancel"); !errors.Is(err, context.Canceled) {
			t.Fatalf("Allow(canceled) error = %v, want context.Canceled", err)
		}
	})

	t.Run("RecoversAfterWindow", func(t *testing.T) {
		lim, advance := factory(t, ratelimit.PerSecond(3))
		ctx := context.Background()

		if res, err := lim.AllowN(ctx, "key-recover", 3); err != nil || !res.Allowed {
			t.Fatalf("initial AllowN(3) failed: %+v, %v", res, err)
		}
		if res, err := lim.Allow(ctx, "key-recover"); err != nil || res.Allowed {
			t.Fatalf("expected rejection before advancing time: %+v, %v", res, err)
		}

		// Advancing 2 full windows guarantees full recovery for every algorithm.
		advance(2 * time.Second)
		res, err := lim.Allow(ctx, "key-recover")
		if err != nil || !res.Allowed {
			t.Fatalf("expected Allowed=true after 2 windows, got %+v, %v", res, err)
		}
	})
}
