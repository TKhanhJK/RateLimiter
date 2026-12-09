package memory

import (
	"fmt"
	"runtime"
	"testing"
	"time"

	"github.com/TKhanhJK/RateLimiter/internal/clock"
)

func TestShardedStoreSweepAndClose(t *testing.T) {
	start := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	fc := clock.NewFake(start)

	store := newShardedStore[int](8, fc, 10*time.Second, time.Hour)
	defer func() { _ = store.close() }()

	for i := range 20 {
		key := fmt.Sprintf("key-%d", i)
		store.withEntry(key, fc.Now(), func(val *int, existed bool) {
			if existed {
				t.Errorf("expected new entry for %s", key)
			}
			*val = i
		})
	}
	if got := store.len(); got != 20 {
		t.Fatalf("len() = %d, want 20", got)
	}

	// Refresh half of the keys at t+5s.
	fc.Advance(5 * time.Second)
	for i := range 10 {
		key := fmt.Sprintf("key-%d", i)
		store.withEntry(key, fc.Now(), func(val *int, existed bool) {
			if !existed {
				t.Errorf("expected existing entry for %s", key)
			}
		})
	}

	// At t+10s, the unrefreshed 10 keys expire while the refreshed 10 remain.
	fc.Advance(5 * time.Second)
	store.sweep(fc.Now())
	if got := store.len(); got != 10 {
		t.Fatalf("len() after first sweep = %d, want 10", got)
	}

	// At t+15s, the remaining 10 keys expire.
	fc.Advance(5 * time.Second)
	store.sweep(fc.Now())
	if got := store.len(); got != 0 {
		t.Fatalf("len() after second sweep = %d, want 0", got)
	}

	// Closing multiple times must be idempotent.
	if err := store.close(); err != nil {
		t.Fatalf("first close() error = %v", err)
	}
	if err := store.close(); err != nil {
		t.Fatalf("second close() error = %v", err)
	}
	if !store.isClosed() {
		t.Fatal("expected store.isClosed() == true after close()")
	}
}

func TestShardedStoreNoGoroutineLeak(t *testing.T) {
	fc := clock.NewFake(time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC))

	// Allow any transient runtime goroutines to settle before measuring baseline.
	runtime.GC()
	before := runtime.NumGoroutine()

	const count = 20
	stores := make([]*shardedStore[int], 0, count)
	for range count {
		stores = append(stores, newShardedStore[int](4, fc, time.Minute, time.Hour))
	}

	during := runtime.NumGoroutine()
	if during < before+count {
		t.Fatalf("expected at least %d goroutines while stores open, got %d", before+count, during)
	}

	for _, s := range stores {
		if err := s.close(); err != nil {
			t.Fatalf("close() error = %v", err)
		}
	}

	runtime.GC()
	after := runtime.NumGoroutine()
	if after > before+2 {
		t.Fatalf("goroutine leak detected: before=%d, after=%d", before, after)
	}
}
