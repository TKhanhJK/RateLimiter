package ratelimit_test

import (
	"errors"
	"testing"
	"time"

	ratelimit "github.com/TKhanhJK/RateLimiter"
	"github.com/TKhanhJK/RateLimiter/internal/clock"
)

func TestRateConstructorsAndHelpers(t *testing.T) {
	tests := []struct {
		name      string
		rate      ratelimit.Rate
		wantBurst int
		wantRPS   float64
	}{
		{
			name:      "PerSecond",
			rate:      ratelimit.PerSecond(10),
			wantBurst: 10,
			wantRPS:   10,
		},
		{
			name:      "PerMinute",
			rate:      ratelimit.PerMinute(60),
			wantBurst: 60,
			wantRPS:   1,
		},
		{
			name:      "PerHour",
			rate:      ratelimit.PerHour(3600),
			wantBurst: 3600,
			wantRPS:   1,
		},
		{
			name:      "ZeroBurstDefaultsToLimit",
			rate:      ratelimit.Rate{Limit: 5, Window: time.Second},
			wantBurst: 5,
			wantRPS:   5,
		},
		{
			name:      "CustomBurst",
			rate:      ratelimit.Rate{Limit: 5, Window: time.Second, Burst: 20},
			wantBurst: 20,
			wantRPS:   5,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if err := tc.rate.Validate(); err != nil {
				t.Fatalf("Validate() unexpected error: %v", err)
			}
			if got := tc.rate.EffectiveBurst(); got != tc.wantBurst {
				t.Errorf("EffectiveBurst() = %d, want %d", got, tc.wantBurst)
			}
			if got := tc.rate.RefillPerSecond(); got != tc.wantRPS {
				t.Errorf("RefillPerSecond() = %v, want %v", got, tc.wantRPS)
			}
		})
	}
}

func TestRateValidateErrors(t *testing.T) {
	invalid := []struct {
		name string
		rate ratelimit.Rate
	}{
		{name: "ZeroLimit", rate: ratelimit.Rate{Limit: 0, Window: time.Second}},
		{name: "NegativeLimit", rate: ratelimit.Rate{Limit: -1, Window: time.Second}},
		{name: "ZeroWindow", rate: ratelimit.Rate{Limit: 10, Window: 0}},
		{name: "NegativeWindow", rate: ratelimit.Rate{Limit: 10, Window: -time.Second}},
		{name: "NegativeBurst", rate: ratelimit.Rate{Limit: 10, Window: time.Second, Burst: -5}},
	}

	for _, tc := range invalid {
		t.Run(tc.name, func(t *testing.T) {
			err := tc.rate.Validate()
			if !errors.Is(err, ratelimit.ErrInvalidRate) {
				t.Fatalf("Validate() error = %v, want errors.Is(_, ErrInvalidRate)", err)
			}
		})
	}
}

func TestApplyOptions(t *testing.T) {
	t.Run("Defaults", func(t *testing.T) {
		cfg := ratelimit.ApplyOptions()
		if cfg.Clock == nil {
			t.Fatal("default Clock must not be nil")
		}
		if cfg.Shards != ratelimit.DefaultShards {
			t.Errorf("Shards = %d, want %d", cfg.Shards, ratelimit.DefaultShards)
		}
		if cfg.CleanupInterval != ratelimit.DefaultCleanupInterval {
			t.Errorf("CleanupInterval = %v, want %v", cfg.CleanupInterval, ratelimit.DefaultCleanupInterval)
		}
		if cfg.KeyPrefix != ratelimit.DefaultKeyPrefix {
			t.Errorf("KeyPrefix = %q, want %q", cfg.KeyPrefix, ratelimit.DefaultKeyPrefix)
		}
	})

	t.Run("OverridesAndIgnoredInvalidValues", func(t *testing.T) {
		fc := clock.NewFake(time.Date(2026, 6, 1, 0, 0, 0, 0, time.UTC))
		cfg := ratelimit.ApplyOptions(
			nil,
			ratelimit.WithClock(fc),
			ratelimit.WithClock(nil),
			ratelimit.WithKeyTTL(10*time.Minute),
			ratelimit.WithKeyTTL(-time.Second),
			ratelimit.WithCleanupInterval(30*time.Second),
			ratelimit.WithCleanupInterval(0),
			ratelimit.WithShards(64),
			ratelimit.WithShards(0),
			ratelimit.WithKeyPrefix("custom"),
			ratelimit.WithKeyPrefix(""),
		)

		if cfg.Clock != fc {
			t.Error("Clock was not overridden or was clobbered by nil")
		}
		if cfg.KeyTTL != 10*time.Minute {
			t.Errorf("KeyTTL = %v, want 10m", cfg.KeyTTL)
		}
		if cfg.CleanupInterval != 30*time.Second {
			t.Errorf("CleanupInterval = %v, want 30s", cfg.CleanupInterval)
		}
		if cfg.Shards != 64 {
			t.Errorf("Shards = %d, want 64", cfg.Shards)
		}
		if cfg.KeyPrefix != "custom" {
			t.Errorf("KeyPrefix = %q, want %q", cfg.KeyPrefix, "custom")
		}
	})
}
