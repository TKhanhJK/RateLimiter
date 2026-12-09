package clock_test

import (
	"sync"
	"testing"
	"time"

	"github.com/TKhanhJK/RateLimiter/internal/clock"
)

func TestRealClock(t *testing.T) {
	before := time.Now()
	got := (clock.Real{}).Now()
	after := time.Now()

	if got.Before(before) || got.After(after) {
		t.Fatalf("Real.Now() = %v, want between %v and %v", got, before, after)
	}
}

func TestFakeClock(t *testing.T) {
	start := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	fc := clock.NewFake(start)

	if got := fc.Now(); !got.Equal(start) {
		t.Fatalf("initial Now() = %v, want %v", got, start)
	}

	fc.Advance(5 * time.Second)
	if want := start.Add(5 * time.Second); !fc.Now().Equal(want) {
		t.Fatalf("after Advance Now() = %v, want %v", fc.Now(), want)
	}

	target := start.Add(time.Hour)
	fc.Set(target)
	if !fc.Now().Equal(target) {
		t.Fatalf("after Set Now() = %v, want %v", fc.Now(), target)
	}
}

func TestFakeClockConcurrent(t *testing.T) {
	fc := clock.NewFake(time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC))

	var wg sync.WaitGroup
	for range 50 {
		wg.Add(2)
		go func() {
			defer wg.Done()
			fc.Advance(time.Millisecond)
		}()
		go func() {
			defer wg.Done()
			_ = fc.Now()
		}()
	}
	wg.Wait()

	want := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC).Add(50 * time.Millisecond)
	if got := fc.Now(); !got.Equal(want) {
		t.Fatalf("after 50 concurrent advances got %v, want %v", got, want)
	}
}
