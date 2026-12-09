package redis

import (
	"context"
	"fmt"
	"math"
	"time"

	ratelimit "github.com/TKhanhJK/RateLimiter"
	goredis "github.com/redis/go-redis/v9"
)

var _ ratelimit.Limiter = (*TokenBucket)(nil)

// TokenBucket is a distributed Redis token bucket rate limiter.
// Each check executes a single atomic Lua script using Redis server TIME.
type TokenBucket struct {
	client    goredis.UniversalClient
	rate      ratelimit.Rate
	burst     int
	ratePerMs float64
	ttlMs     int64
	prefix    string
}

// NewTokenBucket creates a new Redis-backed TokenBucket limiter.
func NewTokenBucket(client goredis.UniversalClient, rate ratelimit.Rate, opts ...ratelimit.Option) (*TokenBucket, error) {
	if client == nil {
		return nil, ErrNilClient
	}
	if err := rate.Validate(); err != nil {
		return nil, err
	}

	cfg := ratelimit.ApplyOptions(opts...)
	burst := rate.EffectiveBurst()
	ratePerMs := float64(rate.Limit) / float64(rate.Window.Milliseconds())
	if rate.Window < time.Millisecond {
		ratePerMs = float64(rate.Limit) / (float64(rate.Window) / float64(time.Millisecond))
	}

	ttl := cfg.KeyTTL
	if ttl <= 0 {
		fullRefill := time.Duration(math.Ceil((float64(burst) / rate.RefillPerSecond()) * float64(time.Second)))
		ttl = max(2*fullRefill, 2*rate.Window)
	}
	ttlMs := max(ttl.Milliseconds(), int64(1))

	return &TokenBucket{
		client:    client,
		rate:      rate,
		burst:     burst,
		ratePerMs: ratePerMs,
		ttlMs:     ttlMs,
		prefix:    cfg.KeyPrefix,
	}, nil
}

// Allow reports whether a single request for key is permitted.
func (tb *TokenBucket) Allow(ctx context.Context, key string) (ratelimit.Result, error) {
	return tb.AllowN(ctx, key, 1)
}

// AllowN reports whether n requests for key are permitted using an atomic Lua script.
func (tb *TokenBucket) AllowN(ctx context.Context, key string, n int) (ratelimit.Result, error) {
	if err := ctx.Err(); err != nil {
		return ratelimit.Result{}, err
	}
	if n <= 0 {
		return ratelimit.Result{}, ratelimit.ErrInvalidN
	}

	redisKey := formatKey(tb.prefix, key)
	raw, err := tokenBucketScript.Run(ctx, tb.client, []string{redisKey},
		tb.burst, tb.ratePerMs, n, tb.ttlMs,
	).Result()
	if err != nil {
		return ratelimit.Result{}, fmt.Errorf("ratelimit/redis tokenbucket eval: %w", err)
	}

	return parseScriptResult(raw, tb.burst)
}
