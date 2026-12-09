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

func TestFixedWindowBasicAndBoundary(t *testing.T) {
	start := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	fc := clock.NewFake(start)

	fw, err := memory.NewFixedWindow(ratelimit.PerSecond(3), ratelimit.WithClock(fc))
	if err != nil {
		t.Fatalf("NewFixedWindow() error = %v", err)
	}
	defer func() { _ = fw.Close() }()

	ctx := context.Background()

	// Move 200ms into the first window [0s, 1s).
	fc.Advance(200 * time.Millisecond)

	for i := range 3 {
		res, err := fw.Allow(ctx, "user:1")
		if err != nil {
			t.Fatalf("req %d unexpected error: %v", i+1, err)
		}
		if !res.Allowed {
			t.Fatalf("req %d expected Allowed=true", i+1)
		}
		wantRemaining := 2 - i
		if res.Remaining != wantRemaining {
			t.Errorf("req %d Remaining = %d, want %d", i+1, res.Remaining, wantRemaining)
		}
		if res.Limit != 3 {
			t.Errorf("req %d Limit = %d, want 3", i+1, res.Limit)
		}
		if res.RetryAfter != 0 {
			t.Errorf("req %d RetryAfter = %v, want 0", i+1, res.RetryAfter)
		}
		if res.ResetAfter != 800*time.Millisecond {
			t.Errorf("req %d ResetAfter = %v, want 800ms", i+1, res.ResetAfter)
		}
	}

	// 4th request in the same window must be rejected.
	res, err := fw.Allow(ctx, "user:1")
	if err != nil {
		t.Fatalf("4th req unexpected error: %v", err)
	}
	if res.Allowed {
		t.Fatal("4th req expected Allowed=false")
	}
	if res.Remaining != 0 {
		t.Errorf("4th req Remaining = %d, want 0", res.Remaining)
	}
	if res.RetryAfter != 800*time.Millisecond {
		t.Errorf("4th req RetryAfter = %v, want 800ms", res.RetryAfter)
	}

	// 1ns before window boundary: still rejected.
	fc.Advance(800*time.Millisecond - time.Nanosecond)
	res, err = fw.Allow(ctx, "user:1")
	if err != nil {
		t.Fatalf("pre-boundary req unexpected error: %v", err)
	}
	if res.Allowed {
		t.Fatal("expected rejection 1ns before window boundary")
	}
	if res.RetryAfter != time.Nanosecond {
		t.Errorf("RetryAfter = %v, want 1ns", res.RetryAfter)
	}

	// Exact window boundary: resets cleanly.
	fc.Advance(time.Nanosecond)
	res, err = fw.Allow(ctx, "user:1")
	if err != nil {
		t.Fatalf("boundary req unexpected error: %v", err)
	}
	if !res.Allowed || res.Remaining != 2 || res.ResetAfter != time.Second {
		t.Fatalf("at boundary got %+v, want Allowed=true Remaining=2 ResetAfter=1s", res)
	}
}

func TestFixedWindowAllowN(t *testing.T) {
	fc := clock.NewFake(time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC))
	fw, err := memory.NewFixedWindow(ratelimit.PerSecond(5), ratelimit.WithClock(fc))
	if err != nil {
		t.Fatalf("NewFixedWindow() error = %v", err)
	}
	defer func() { _ = fw.Close() }()

	ctx := context.Background()

	// Invalid n <= 0.
	if _, err := fw.AllowN(ctx, "k", 0); !errors.Is(err, ratelimit.ErrInvalidN) {
		t.Fatalf("AllowN(0) error = %v, want ErrInvalidN", err)
	}
	if _, err := fw.AllowN(ctx, "k", -2); !errors.Is(err, ratelimit.ErrInvalidN) {
		t.Fatalf("AllowN(-2) error = %v, want ErrInvalidN", err)
	}

	// Consume 3 of 5.
	res, err := fw.AllowN(ctx, "k", 3)
	if err != nil || !res.Allowed || res.Remaining != 2 {
		t.Fatalf("AllowN(3) = %+v, %v; want Allowed=true Remaining=2", res, err)
	}

	// Request 3 more -> rejected without consuming the remaining 2.
	res, err = fw.AllowN(ctx, "k", 3)
	if err != nil || res.Allowed || res.Remaining != 2 || res.RetryAfter != time.Second {
		t.Fatalf("AllowN(3) when 2 left = %+v, %v; want Allowed=false Remaining=2 RetryAfter=1s", res, err)
	}

	// Requesting n > limit is rejected with RetryAfter == 0.
	res, err = fw.AllowN(ctx, "k", 6)
	if err != nil || res.Allowed || res.RetryAfter != 0 {
		t.Fatalf("AllowN(6) = %+v, %v; want Allowed=false RetryAfter=0", res, err)
	}

	// The remaining 2 are still available.
	res, err = fw.AllowN(ctx, "k", 2)
	if err != nil || !res.Allowed || res.Remaining != 0 {
		t.Fatalf("AllowN(2) = %+v, %v; want Allowed=true Remaining=0", res, err)
	}
}

func TestFixedWindowErrorsAndClose(t *testing.T) {
	if _, err := memory.NewFixedWindow(ratelimit.Rate{}); !errors.Is(err, ratelimit.ErrInvalidRate) {
		t.Fatalf("NewFixedWindow(invalid) error = %v, want ErrInvalidRate", err)
	}

	fc := clock.NewFake(time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC))
	fw, err := memory.NewFixedWindow(ratelimit.PerSecond(2), ratelimit.WithClock(fc))
	if err != nil {
		t.Fatalf("NewFixedWindow() error = %v", err)
	}

	canceledCtx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := fw.Allow(canceledCtx, "k"); !errors.Is(err, context.Canceled) {
		t.Fatalf("Allow(canceled) error = %v, want context.Canceled", err)
	}

	if err := fw.Close(); err != nil {
		t.Fatalf("Close() error = %v", err)
	}
	if err := fw.Close(); err != nil {
		t.Fatalf("second Close() error = %v", err)
	}
	if _, err := fw.Allow(context.Background(), "k"); !errors.Is(err, ratelimit.ErrClosed) {
		t.Fatalf("Allow after Close() error = %v, want ErrClosed", err)
	}
}
