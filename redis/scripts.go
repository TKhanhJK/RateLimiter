// Package redis provides distributed, atomic Redis rate limiter implementations
// powered by embedded Lua scripts and Redis server TIME.
package redis

import (
	_ "embed"
	"errors"
	"fmt"
	"time"

	ratelimit "github.com/TKhanhJK/RateLimiter"
	goredis "github.com/redis/go-redis/v9"
)

// ErrNilClient is returned when a nil Redis client is passed to a constructor.
var ErrNilClient = errors.New("ratelimit/redis: nil redis client")

//go:embed scripts/tokenbucket.lua
var tokenBucketLua string

//go:embed scripts/slidingwindow.lua
var slidingWindowLua string

var (
	tokenBucketScript   = goredis.NewScript(tokenBucketLua)
	slidingWindowScript = goredis.NewScript(slidingWindowLua)
)

func formatKey(prefix, key string) string {
	return "rl:" + prefix + ":" + key
}

func parseScriptResult(raw any, limit int) (ratelimit.Result, error) {
	vals, ok := raw.([]any)
	if !ok || len(vals) != 4 {
		return ratelimit.Result{}, fmt.Errorf("ratelimit/redis: unexpected script response %T", raw)
	}

	allowed, ok1 := vals[0].(int64)
	remaining, ok2 := vals[1].(int64)
	retryMs, ok3 := vals[2].(int64)
	resetMs, ok4 := vals[3].(int64)
	if !ok1 || !ok2 || !ok3 || !ok4 {
		return ratelimit.Result{}, fmt.Errorf("ratelimit/redis: invalid script value types: %#v", vals)
	}

	return ratelimit.Result{
		Allowed:    allowed == 1,
		Remaining:  int(remaining),
		Limit:      limit,
		RetryAfter: time.Duration(retryMs) * time.Millisecond,
		ResetAfter: time.Duration(resetMs) * time.Millisecond,
	}, nil
}
