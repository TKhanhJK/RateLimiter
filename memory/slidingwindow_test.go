package memory_test

import (
	"context"
	"errors"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	ratelimit "github.com/TKhanhJK/RateLimiter"
	"github.com/TKhanhJK/RateLimiter/internal/clock"
	"github.com/TKhanhJK/RateLimiter/internal/contracttest"
	"github.com/TKhanhJK/RateLimiter/memory"
)

func TestSlidingWindowCounterWeightedEstimate(t *testing.T) {
	start := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	fc := clock.NewFake(start)

	sw, err := memory.NewSlidingWindowCounter(ratelimit.PerSecond(10), ratelimit.WithClock(fc))
	if err != nil {
		t.Fatalf("NewSlidingWindowCounter() error = %v", err)
	}
	defer func() { _ = sw.Close() }()

	ctx := context.Background()

	// Window 0 [0s, 1s): send 8 requests at t=0.5s.
	fc.Advance(500 * time.Millisecond)
	if res, err := sw.AllowN(ctx, "k", 8); err != nil || !res.Allowed || res.Remaining != 2 {
		t.Fatalf("window 0 AllowN(8) = %+v, %v; want Allowed=true Remaining=2", res, err)
	}

	// Window 1 [1s, 2s) at t=1.25s: weight = 0.75, prevCount = 8 -> estimate = 6.0.
	// Remaining capacity is 4 requests.
	fc.Set(start.Add(1250 * time.Millisecond))
	res, err := sw.AllowN(ctx, "k", 4)
	if err != nil || !res.Allowed || res.Remaining != 0 {
		t.Fatalf("at 1.25s AllowN(4) = %+v, %v; want Allowed=true Remaining=0", res, err)
	}

	// Next request at t=1.25s is rejected; needs 1 unit to decay from prevCount=8 -> 125ms.
	res, err = sw.Allow(ctx, "k")
	if err != nil || res.Allowed || res.RetryAfter != 125*time.Millisecond {
		t.Fatalf("at 1.25s 5th req = %+v, %v; want Allowed=false RetryAfter=125ms", res, err)
	}

	// Advancing by RetryAfter (125ms -> t=1.375s, weight=0.625, prev=5.0 + curr=4 = 9.0) allows 1 more.
	fc.Advance(res.RetryAfter)
	res, err = sw.Allow(ctx, "k")
	if err != nil || !res.Allowed || res.Remaining != 0 {
		t.Fatalf("after RetryAfter Allow = %+v, %v; want Allowed=true Remaining=0", res, err)
	}

	// Skipping 2+ idle windows resets both prevCount and currCount to 0.
	fc.Advance(3 * time.Second)
	res, err = sw.AllowN(ctx, "k", 10)
	if err != nil || !res.Allowed || res.Remaining != 0 {
		t.Fatalf("after 2+ idle windows AllowN(10) = %+v, %v; want Allowed=true Remaining=0", res, err)
	}
}

// TestSlidingWindowBlocksFixedWindowBoundaryBurst proves that a burst of ~2x limit
// across a window boundary succeeds under FixedWindow but is blocked by SlidingWindowCounter.
func TestSlidingWindowBlocksFixedWindowBoundaryBurst(t *testing.T) {
	start := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	fc := clock.NewFake(start)
	rate := ratelimit.PerSecond(10)

	fw, err := memory.NewFixedWindow(rate, ratelimit.WithClock(fc))
	if err != nil {
		t.Fatalf("NewFixedWindow() error = %v", err)
	}
	defer func() { _ = fw.Close() }()

	sw, err := memory.NewSlidingWindowCounter(rate, ratelimit.WithClock(fc))
	if err != nil {
		t.Fatalf("NewSlidingWindowCounter() error = %v", err)
	}
	defer func() { _ = sw.Close() }()

	ctx := context.Background()

	// At t=0.9s (100ms before boundary): send 10 requests to both limiters.
	fc.Set(start.Add(900 * time.Millisecond))
	fwAllowed, swAllowed := 0, 0
	for range 10 {
		if r, _ := fw.Allow(ctx, "attacker"); r.Allowed {
			fwAllowed++
		}
		if r, _ := sw.Allow(ctx, "attacker"); r.Allowed {
			swAllowed++
		}
	}

	// At t=1.1s (100ms after boundary, only 200ms total elapsed): send 10 more requests.
	fc.Set(start.Add(1100 * time.Millisecond))
	for range 10 {
		if r, _ := fw.Allow(ctx, "attacker"); r.Allowed {
			fwAllowed++
		}
		if r, _ := sw.Allow(ctx, "attacker"); r.Allowed {
			swAllowed++
		}
	}

	// FixedWindow allows 20 (2x limit!) within 200ms.
	if fwAllowed != 20 {
		t.Fatalf("FixedWindow allowed %d requests across boundary, want 20 (2x limit)", fwAllowed)
	}
	// SlidingWindowCounter has weight=0.9 -> estimate=9.0 -> allows only 1 more (11 total, not 20).
	if swAllowed > rate.Limit+1 {
		t.Fatalf("SlidingWindowCounter allowed %d requests across boundary, want <= %d", swAllowed, rate.Limit+1)
	}
	if swAllowed != 11 {
		t.Fatalf("SlidingWindowCounter allowed %d requests across boundary, want 11", swAllowed)
	}
}

func TestSlidingWindowCounterErrorsAndClose(t *testing.T) {
	if _, err := memory.NewSlidingWindowCounter(ratelimit.Rate{}); !errors.Is(err, ratelimit.ErrInvalidRate) {
		t.Fatalf("NewSlidingWindowCounter(invalid) error = %v, want ErrInvalidRate", err)
	}

	fc := clock.NewFake(time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC))
	sw, err := memory.NewSlidingWindowCounter(ratelimit.PerSecond(5), ratelimit.WithClock(fc))
	if err != nil {
		t.Fatalf("NewSlidingWindowCounter() error = %v", err)
	}
	if err := sw.Close(); err != nil {
		t.Fatalf("Close() error = %v", err)
	}
	if _, err := sw.Allow(context.Background(), "k"); !errors.Is(err, ratelimit.ErrClosed) {
		t.Fatalf("Allow after Close() error = %v, want ErrClosed", err)
	}
}

func TestMemoryContractSuites(t *testing.T) {
	start := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)

	t.Run("FixedWindow", func(t *testing.T) {
		contracttest.Run(t, func(t *testing.T, rate ratelimit.Rate) (ratelimit.Limiter, func(time.Duration)) {
			fc := clock.NewFake(start)
			lim, err := memory.NewFixedWindow(rate, ratelimit.WithClock(fc))
			if err != nil {
				t.Fatalf("NewFixedWindow() error = %v", err)
			}
			t.Cleanup(func() { _ = lim.Close() })
			return lim, fc.Advance
		})
	})

	t.Run("TokenBucket", func(t *testing.T) {
		contracttest.Run(t, func(t *testing.T, rate ratelimit.Rate) (ratelimit.Limiter, func(time.Duration)) {
			fc := clock.NewFake(start)
			lim, err := memory.NewTokenBucket(rate, ratelimit.WithClock(fc))
			if err != nil {
				t.Fatalf("NewTokenBucket() error = %v", err)
			}
			t.Cleanup(func() { _ = lim.Close() })
			return lim, fc.Advance
		})
	})

	t.Run("SlidingWindowCounter", func(t *testing.T) {
		contracttest.Run(t, func(t *testing.T, rate ratelimit.Rate) (ratelimit.Limiter, func(time.Duration)) {
			fc := clock.NewFake(start)
			lim, err := memory.NewSlidingWindowCounter(rate, ratelimit.WithClock(fc))
			if err != nil {
				t.Fatalf("NewSlidingWindowCounter() error = %v", err)
			}
			t.Cleanup(func() { _ = lim.Close() })
			return lim, fc.Advance
		})
	})
}

func TestMemoryConcurrency1000GoroutinesSingleKey(t *testing.T) {
	const (
		goroutines = 1000
		limit      = 50
	)
	start := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	rate := ratelimit.PerMinute(limit)

	cases := []struct {
		name string
		new  func(ratelimit.Clock) (ratelimit.Limiter, func() error)
	}{
		{
			name: "FixedWindow",
			new: func(c ratelimit.Clock) (ratelimit.Limiter, func() error) {
				l, err := memory.NewFixedWindow(rate, ratelimit.WithClock(c))
				if err != nil {
					t.Fatalf("NewFixedWindow() error = %v", err)
				}
				return l, l.Close
			},
		},
		{
			name: "TokenBucket",
			new: func(c ratelimit.Clock) (ratelimit.Limiter, func() error) {
				l, err := memory.NewTokenBucket(rate, ratelimit.WithClock(c))
				if err != nil {
					t.Fatalf("NewTokenBucket() error = %v", err)
				}
				return l, l.Close
			},
		},
		{
			name: "SlidingWindowCounter",
			new: func(c ratelimit.Clock) (ratelimit.Limiter, func() error) {
				l, err := memory.NewSlidingWindowCounter(rate, ratelimit.WithClock(c))
				if err != nil {
					t.Fatalf("NewSlidingWindowCounter() error = %v", err)
				}
				return l, l.Close
			},
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			fc := clock.NewFake(start)
			lim, closeFn := tc.new(fc)
			defer func() { _ = closeFn() }()

			ctx := context.Background()
			ready := make(chan struct{})
			var wg sync.WaitGroup
			var allowed atomic.Int64

			for range goroutines {
				wg.Add(1)
				go func() {
					defer wg.Done()
					<-ready
					res, err := lim.Allow(ctx, "hot-key")
					if err != nil {
						t.Errorf("Allow() unexpected error: %v", err)
						return
					}
					if res.Allowed {
						allowed.Add(1)
					}
				}()
			}

			close(ready)
			wg.Wait()

			if got := allowed.Load(); got != limit {
				t.Fatalf("allowed = %d, want exactly %d", got, limit)
			}
		})
	}
}
