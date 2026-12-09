package memory

import (
	"context"
	"math"
	"time"

	ratelimit "github.com/TKhanhJK/RateLimiter"
)

var _ ratelimit.Limiter = (*SlidingWindowCounter)(nil)

type slidingWindowState struct {
	windowStart time.Time
	currCount   int
	prevCount   int
}

// SlidingWindowCounter is a concurrency-safe in-memory sliding window counter rate limiter.
// It approximates a rolling window by weighting the previous window's count by the remaining
// fraction of the current window, preventing the 2x boundary burst of FixedWindow.
type SlidingWindowCounter struct {
	rate  ratelimit.Rate
	clk   ratelimit.Clock
	store *shardedStore[slidingWindowState]
}

// NewSlidingWindowCounter creates a new in-memory SlidingWindowCounter limiter for rate.
// Call Close when the limiter is no longer needed to stop the background cleanup goroutine.
func NewSlidingWindowCounter(rate ratelimit.Rate, opts ...ratelimit.Option) (*SlidingWindowCounter, error) {
	if err := rate.Validate(); err != nil {
		return nil, err
	}
	cfg := ratelimit.ApplyOptions(opts...)
	keyTTL := cfg.KeyTTL
	if keyTTL <= 0 {
		keyTTL = 2 * rate.Window
	}

	return &SlidingWindowCounter{
		rate:  rate,
		clk:   cfg.Clock,
		store: newShardedStore[slidingWindowState](cfg.Shards, cfg.Clock, keyTTL, cfg.CleanupInterval),
	}, nil
}

// Allow reports whether a single request for key is permitted.
func (sw *SlidingWindowCounter) Allow(ctx context.Context, key string) (ratelimit.Result, error) {
	return sw.AllowN(ctx, key, 1)
}

// AllowN reports whether n requests for key are permitted under the weighted sliding window estimate.
func (sw *SlidingWindowCounter) AllowN(ctx context.Context, key string, n int) (ratelimit.Result, error) {
	if err := ctx.Err(); err != nil {
		return ratelimit.Result{}, err
	}
	if sw.store.isClosed() {
		return ratelimit.Result{}, ratelimit.ErrClosed
	}
	if n <= 0 {
		return ratelimit.Result{}, ratelimit.ErrInvalidN
	}

	now := sw.clk.Now()
	currentWindow := now.Truncate(sw.rate.Window)
	elapsed := now.Sub(currentWindow)
	resetAfter := currentWindow.Add(sw.rate.Window).Sub(now)
	weight := 1.0 - float64(elapsed)/float64(sw.rate.Window)
	limitF := float64(sw.rate.Limit)

	var res ratelimit.Result
	sw.store.withEntry(key, now, func(state *slidingWindowState, existed bool) {
		if !existed {
			state.windowStart = currentWindow
			state.currCount = 0
			state.prevCount = 0
		} else if currentWindow.After(state.windowStart) {
			if currentWindow.Sub(state.windowStart) == sw.rate.Window {
				state.prevCount = state.currCount
			} else {
				state.prevCount = 0
			}
			state.currCount = 0
			state.windowStart = currentWindow
		}

		estimate := float64(state.prevCount)*weight + float64(state.currCount)
		if estimate+float64(n) <= limitF+floatEpsilon {
			state.currCount += n
			newEstimate := estimate + float64(n)
			rem := max(int(math.Floor(limitF-newEstimate+floatEpsilon)), 0)
			res = ratelimit.Result{
				Allowed:    true,
				Remaining:  rem,
				Limit:      sw.rate.Limit,
				ResetAfter: resetAfter,
			}
			return
		}

		rem := max(int(math.Floor(limitF-estimate+floatEpsilon)), 0)
		var retryAfter time.Duration
		if n <= sw.rate.Limit {
			retryAfter = sw.retryAfter(state.prevCount, state.currCount, estimate, n, resetAfter)
		}
		res = ratelimit.Result{
			Allowed:    false,
			Remaining:  rem,
			Limit:      sw.rate.Limit,
			RetryAfter: retryAfter,
			ResetAfter: resetAfter,
		}
	})

	return res, nil
}

func (sw *SlidingWindowCounter) retryAfter(prevCount, currCount int, estimate float64, n int, resetAfter time.Duration) time.Duration {
	limitF := float64(sw.rate.Limit)
	if currCount+n <= sw.rate.Limit && prevCount > 0 {
		excess := estimate + float64(n) - limitF
		ns := (excess / float64(prevCount)) * float64(sw.rate.Window)
		d := time.Duration(math.Ceil(ns - 1e-6))
		if d > resetAfter {
			return resetAfter
		}
		if d < 0 {
			return 0
		}
		return d
	}

	// Current window alone cannot accommodate n; wait for the next window
	// plus any decay needed once currCount rolls over into prevCount.
	if currCount == 0 {
		return resetAfter
	}
	nextExcess := float64(currCount+n) - limitF
	if nextExcess <= floatEpsilon {
		return resetAfter
	}
	ns := (nextExcess / float64(currCount)) * float64(sw.rate.Window)
	return resetAfter + time.Duration(math.Ceil(ns-1e-6))
}

// Close stops the background TTL cleanup goroutine and prevents further operations.
// Calling Close more than once is safe and returns nil.
func (sw *SlidingWindowCounter) Close() error {
	return sw.store.close()
}
