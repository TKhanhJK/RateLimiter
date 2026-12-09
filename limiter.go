package ratelimit

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/TKhanhJK/RateLimiter/internal/clock"
)

// Sentinel errors returned by rate limiters.
var (
	// ErrInvalidRate indicates that a Rate has a non-positive Limit or Window, or a negative Burst.
	ErrInvalidRate = errors.New("ratelimit: invalid rate")
	// ErrInvalidN indicates that AllowN was called with a non-positive count.
	ErrInvalidN = errors.New("ratelimit: n must be positive")
	// ErrClosed indicates that an operation was attempted after Close was called.
	ErrClosed = errors.New("ratelimit: limiter is closed")
)

// Default configuration values applied when options are not explicitly provided.
const (
	DefaultShards          = 32
	DefaultCleanupInterval = time.Minute
	DefaultKeyPrefix       = "default"
)

// Clock provides the current time. Inject a fake Clock in tests to avoid time.Sleep.
type Clock interface {
	Now() time.Time
}

// Rate defines a limit of Limit requests per Window, with an optional Burst capacity.
// For algorithms that support burst (such as Token Bucket), a zero Burst defaults to Limit.
type Rate struct {
	Limit  int
	Window time.Duration
	Burst  int
}

// PerSecond returns a Rate allowing n requests per second with a burst of n.
func PerSecond(n int) Rate {
	return Rate{Limit: n, Window: time.Second, Burst: n}
}

// PerMinute returns a Rate allowing n requests per minute with a burst of n.
func PerMinute(n int) Rate {
	return Rate{Limit: n, Window: time.Minute, Burst: n}
}

// PerHour returns a Rate allowing n requests per hour with a burst of n.
func PerHour(n int) Rate {
	return Rate{Limit: n, Window: time.Hour, Burst: n}
}

// Validate checks that the Rate parameters are well-formed.
func (r Rate) Validate() error {
	if r.Limit <= 0 {
		return fmt.Errorf("%w: limit must be > 0, got %d", ErrInvalidRate, r.Limit)
	}
	if r.Window <= 0 {
		return fmt.Errorf("%w: window must be > 0, got %v", ErrInvalidRate, r.Window)
	}
	if r.Burst < 0 {
		return fmt.Errorf("%w: burst must be >= 0, got %d", ErrInvalidRate, r.Burst)
	}
	return nil
}

// EffectiveBurst returns Burst if positive, otherwise Limit.
func (r Rate) EffectiveBurst() int {
	if r.Burst > 0 {
		return r.Burst
	}
	return r.Limit
}

// RefillPerSecond returns the steady-state refill rate in tokens per second.
func (r Rate) RefillPerSecond() float64 {
	return float64(r.Limit) / r.Window.Seconds()
}

// Result describes the outcome of a rate limit check.
type Result struct {
	// Allowed reports whether the request is permitted.
	Allowed bool
	// Remaining is the number of remaining requests available after this check.
	Remaining int
	// Limit is the maximum number of requests allowed (window limit or burst capacity).
	Limit int
	// RetryAfter is how long the caller should wait before retrying a rejected request.
	// It is zero when Allowed is true.
	RetryAfter time.Duration
	// ResetAfter is how long until the limiter state resets (full bucket or end of window).
	ResetAfter time.Duration
}

// Limiter checks whether requests for a given key are within the configured rate limit.
// Being rate-limited is a normal outcome (Allowed: false, err: nil).
// A non-nil error indicates a backend failure or invalid input.
type Limiter interface {
	// Allow reports whether a single request for key is permitted.
	Allow(ctx context.Context, key string) (Result, error)
	// AllowN reports whether n requests for key are permitted.
	AllowN(ctx context.Context, key string, n int) (Result, error)
}

// Config holds resolved options for constructing a Limiter implementation.
type Config struct {
	Clock           Clock
	KeyTTL          time.Duration
	CleanupInterval time.Duration
	Shards          int
	KeyPrefix       string
}

// Option configures a Limiter via functional options.
type Option func(*Config)

// DefaultConfig returns a Config populated with sensible defaults.
func DefaultConfig() Config {
	return Config{
		Clock:           clock.Real{},
		CleanupInterval: DefaultCleanupInterval,
		Shards:          DefaultShards,
		KeyPrefix:       DefaultKeyPrefix,
	}
}

// ApplyOptions builds a Config starting from DefaultConfig and applying opts in order.
func ApplyOptions(opts ...Option) Config {
	cfg := DefaultConfig()
	for _, opt := range opts {
		if opt != nil {
			opt(&cfg)
		}
	}
	return cfg
}

// WithClock overrides the Clock used by the limiter. Nil values are ignored.
func WithClock(c Clock) Option {
	return func(cfg *Config) {
		if c != nil {
			cfg.Clock = c
		}
	}
}

// WithKeyTTL sets the expiration TTL for idle keys. Non-positive values are ignored.
func WithKeyTTL(ttl time.Duration) Option {
	return func(cfg *Config) {
		if ttl > 0 {
			cfg.KeyTTL = ttl
		}
	}
}

// WithCleanupInterval sets how often an in-memory store sweeps expired keys.
// Non-positive values are ignored.
func WithCleanupInterval(d time.Duration) Option {
	return func(cfg *Config) {
		if d > 0 {
			cfg.CleanupInterval = d
		}
	}
}

// WithShards sets the number of lock shards for an in-memory store.
// Non-positive values are ignored.
func WithShards(n int) Option {
	return func(cfg *Config) {
		if n > 0 {
			cfg.Shards = n
		}
	}
}

// WithKeyPrefix sets the namespace prefix used by distributed backends (e.g. rl:{prefix}:{key}).
// Empty values are ignored.
func WithKeyPrefix(prefix string) Option {
	return func(cfg *Config) {
		if prefix != "" {
			cfg.KeyPrefix = prefix
		}
	}
}
