package memory

import (
	"context"
	"math"
	"time"

	ratelimit "github.com/TKhanhJK/RateLimiter"
)

var _ ratelimit.Limiter = (*TokenBucket)(nil)

// floatEpsilon absorbs tiny IEEE-754 rounding errors when refilling tokens
// at non-terminating rates (e.g., 3 req/s or 10 req/3s).
const floatEpsilon = 1e-9

type tokenBucketState struct {
	tokens     float64
	lastRefill time.Time
}

// TokenBucket is a concurrency-safe, lazy-refill in-memory token bucket rate limiter.
// Tokens are refilled on demand during Allow/AllowN without any per-key refill goroutine.
type TokenBucket struct {
	rate     ratelimit.Rate
	burst    float64
	burstInt int
	rps      float64
	clk      ratelimit.Clock
	store    *shardedStore[tokenBucketState]
}

// NewTokenBucket creates a new in-memory TokenBucket limiter for rate.
// Call Close when the limiter is no longer needed to stop the background cleanup goroutine.
func NewTokenBucket(rate ratelimit.Rate, opts ...ratelimit.Option) (*TokenBucket, error) {
	if err := rate.Validate(); err != nil {
		return nil, err
	}
	cfg := ratelimit.ApplyOptions(opts...)
	burstInt := rate.EffectiveBurst()
	burst := float64(burstInt)
	rps := rate.RefillPerSecond()

	keyTTL := cfg.KeyTTL
	if keyTTL <= 0 {
		fullRefill := time.Duration(math.Ceil((burst / rps) * float64(time.Second)))
		keyTTL = max(2*fullRefill, 2*rate.Window)
	}

	return &TokenBucket{
		rate:     rate,
		burst:    burst,
		burstInt: burstInt,
		rps:      rps,
		clk:      cfg.Clock,
		store:    newShardedStore[tokenBucketState](cfg.Shards, cfg.Clock, keyTTL, cfg.CleanupInterval),
	}, nil
}

// Allow reports whether a single request for key is permitted.
func (tb *TokenBucket) Allow(ctx context.Context, key string) (ratelimit.Result, error) {
	return tb.AllowN(ctx, key, 1)
}

// AllowN reports whether n tokens are available for key, refilling lazily based on elapsed time.
func (tb *TokenBucket) AllowN(ctx context.Context, key string, n int) (ratelimit.Result, error) {
	if err := ctx.Err(); err != nil {
		return ratelimit.Result{}, err
	}
	if tb.store.isClosed() {
		return ratelimit.Result{}, ratelimit.ErrClosed
	}
	if n <= 0 {
		return ratelimit.Result{}, ratelimit.ErrInvalidN
	}

	now := tb.clk.Now()
	need := float64(n)

	var res ratelimit.Result
	tb.store.withEntry(key, now, func(state *tokenBucketState, existed bool) {
		if !existed {
			state.tokens = tb.burst
			state.lastRefill = now
		} else {
			elapsed := now.Sub(state.lastRefill).Seconds()
			if elapsed > 0 {
				state.tokens = math.Min(tb.burst, state.tokens+elapsed*tb.rps)
				state.lastRefill = now
			}
		}

		if state.tokens+floatEpsilon >= need {
			state.tokens -= need
			if state.tokens < 0 {
				state.tokens = 0
			}
			res = ratelimit.Result{
				Allowed:    true,
				Remaining:  int(math.Floor(state.tokens + floatEpsilon)),
				Limit:      tb.burstInt,
				ResetAfter: tb.durationFor(tb.burst - state.tokens),
			}
			return
		}

		var retryAfter time.Duration
		if n <= tb.burstInt {
			retryAfter = tb.durationFor(need - state.tokens)
		}
		res = ratelimit.Result{
			Allowed:    false,
			Remaining:  int(math.Floor(state.tokens + floatEpsilon)),
			Limit:      tb.burstInt,
			RetryAfter: retryAfter,
			ResetAfter: tb.durationFor(tb.burst - state.tokens),
		}
	})

	return res, nil
}

func (tb *TokenBucket) durationFor(tokens float64) time.Duration {
	if tokens <= floatEpsilon {
		return 0
	}
	ns := (tokens / tb.rps) * float64(time.Second)
	// Subtract a tiny sub-nanosecond epsilon before Ceil so exact durations
	// (e.g., 1ms represented as 1000000.0000000009ns) do not round up by 1ns.
	return time.Duration(math.Ceil(ns - 1e-6))
}

// Close stops the background TTL cleanup goroutine and prevents further operations.
// Calling Close more than once is safe and returns nil.
func (tb *TokenBucket) Close() error {
	return tb.store.close()
}
