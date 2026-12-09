package redis

import (
	"context"
	"fmt"

	ratelimit "github.com/TKhanhJK/RateLimiter"
	goredis "github.com/redis/go-redis/v9"
)

var _ ratelimit.Limiter = (*SlidingWindowCounter)(nil)

// SlidingWindowCounter is a distributed Redis sliding window counter rate limiter.
// Each check executes a single atomic Lua script using Redis server TIME.
type SlidingWindowCounter struct {
	client   goredis.UniversalClient
	rate     ratelimit.Rate
	windowMs int64
	ttlMs    int64
	prefix   string
}

// NewSlidingWindowCounter creates a new Redis-backed SlidingWindowCounter limiter.
func NewSlidingWindowCounter(client goredis.UniversalClient, rate ratelimit.Rate, opts ...ratelimit.Option) (*SlidingWindowCounter, error) {
	if client == nil {
		return nil, ErrNilClient
	}
	if err := rate.Validate(); err != nil {
		return nil, err
	}

	cfg := ratelimit.ApplyOptions(opts...)
	windowMs := max(rate.Window.Milliseconds(), int64(1))

	ttl := cfg.KeyTTL
	if ttl <= 0 {
		ttl = 2 * rate.Window
	}
	ttlMs := max(ttl.Milliseconds(), int64(1))

	return &SlidingWindowCounter{
		client:   client,
		rate:     rate,
		windowMs: windowMs,
		ttlMs:    ttlMs,
		prefix:   cfg.KeyPrefix,
	}, nil
}

// Allow reports whether a single request for key is permitted.
func (sw *SlidingWindowCounter) Allow(ctx context.Context, key string) (ratelimit.Result, error) {
	return sw.AllowN(ctx, key, 1)
}

// AllowN reports whether n requests for key are permitted using an atomic Lua script.
func (sw *SlidingWindowCounter) AllowN(ctx context.Context, key string, n int) (ratelimit.Result, error) {
	if err := ctx.Err(); err != nil {
		return ratelimit.Result{}, err
	}
	if n <= 0 {
		return ratelimit.Result{}, ratelimit.ErrInvalidN
	}

	redisKey := formatKey(sw.prefix, key)
	raw, err := slidingWindowScript.Run(ctx, sw.client, []string{redisKey},
		sw.rate.Limit, sw.windowMs, n, sw.ttlMs,
	).Result()
	if err != nil {
		return ratelimit.Result{}, fmt.Errorf("ratelimit/redis slidingwindow eval: %w", err)
	}

	return parseScriptResult(raw, sw.rate.Limit)
}
