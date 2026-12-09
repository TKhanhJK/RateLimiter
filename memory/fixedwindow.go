package memory

import (
	"context"
	"time"

	ratelimit "github.com/TKhanhJK/RateLimiter"
)

var _ ratelimit.Limiter = (*FixedWindow)(nil)

type fixedWindowState struct {
	windowStart time.Time
	count       int
}

// FixedWindow is a baseline in-memory fixed-window counter rate limiter.
// It is primarily intended for comparative testing and benchmarking against
// TokenBucket and SlidingWindowCounter.
type FixedWindow struct {
	rate  ratelimit.Rate
	clk   ratelimit.Clock
	store *shardedStore[fixedWindowState]
}

// NewFixedWindow creates a new in-memory FixedWindow limiter for rate.
// Call Close when the limiter is no longer needed to stop the background cleanup goroutine.
func NewFixedWindow(rate ratelimit.Rate, opts ...ratelimit.Option) (*FixedWindow, error) {
	if err := rate.Validate(); err != nil {
		return nil, err
	}
	cfg := ratelimit.ApplyOptions(opts...)
	keyTTL := cfg.KeyTTL
	if keyTTL <= 0 {
		keyTTL = 2 * rate.Window
	}

	return &FixedWindow{
		rate:  rate,
		clk:   cfg.Clock,
		store: newShardedStore[fixedWindowState](cfg.Shards, cfg.Clock, keyTTL, cfg.CleanupInterval),
	}, nil
}

// Allow reports whether a single request for key is permitted.
func (fw *FixedWindow) Allow(ctx context.Context, key string) (ratelimit.Result, error) {
	return fw.AllowN(ctx, key, 1)
}

// AllowN reports whether n requests for key are permitted in the current fixed window.
func (fw *FixedWindow) AllowN(ctx context.Context, key string, n int) (ratelimit.Result, error) {
	if err := ctx.Err(); err != nil {
		return ratelimit.Result{}, err
	}
	if fw.store.isClosed() {
		return ratelimit.Result{}, ratelimit.ErrClosed
	}
	if n <= 0 {
		return ratelimit.Result{}, ratelimit.ErrInvalidN
	}

	now := fw.clk.Now()
	windowStart := now.Truncate(fw.rate.Window)
	resetAfter := windowStart.Add(fw.rate.Window).Sub(now)

	var res ratelimit.Result
	fw.store.withEntry(key, now, func(state *fixedWindowState, existed bool) {
		if !existed || !state.windowStart.Equal(windowStart) {
			state.windowStart = windowStart
			state.count = 0
		}

		if state.count+n <= fw.rate.Limit {
			state.count += n
			res = ratelimit.Result{
				Allowed:    true,
				Remaining:  fw.rate.Limit - state.count,
				Limit:      fw.rate.Limit,
				ResetAfter: resetAfter,
			}
			return
		}

		var retryAfter time.Duration
		if n <= fw.rate.Limit {
			retryAfter = resetAfter
		}
		res = ratelimit.Result{
			Allowed:    false,
			Remaining:  fw.rate.Limit - state.count,
			Limit:      fw.rate.Limit,
			RetryAfter: retryAfter,
			ResetAfter: resetAfter,
		}
	})

	return res, nil
}

// Close stops the background TTL cleanup goroutine and prevents further operations.
// Calling Close more than once is safe and returns nil.
func (fw *FixedWindow) Close() error {
	return fw.store.close()
}
