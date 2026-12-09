package middleware_test

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"
	"time"

	ratelimit "github.com/TKhanhJK/RateLimiter"
	"github.com/TKhanhJK/RateLimiter/internal/clock"
	"github.com/TKhanhJK/RateLimiter/memory"
	"github.com/TKhanhJK/RateLimiter/middleware"
)

type failingLimiter struct {
	err error
}

func (f failingLimiter) Allow(_ context.Context, _ string) (ratelimit.Result, error) {
	return ratelimit.Result{}, f.err
}

func (f failingLimiter) AllowN(_ context.Context, _ string, _ int) (ratelimit.Result, error) {
	return ratelimit.Result{}, f.err
}

func okHandler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("ok"))
	})
}

func TestMiddlewareHeadersAnd429(t *testing.T) {
	start := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	fc := clock.NewFake(start)

	lim, err := memory.NewTokenBucket(ratelimit.PerSecond(2), ratelimit.WithClock(fc))
	if err != nil {
		t.Fatalf("NewTokenBucket() error = %v", err)
	}
	defer func() { _ = lim.Close() }()

	mw := middleware.New(lim, middleware.WithClock(fc))
	h := mw(okHandler())

	// First 2 requests succeed with rate-limit headers.
	for i := range 2 {
		req := httptest.NewRequest(http.MethodGet, "/api/items", nil)
		req.RemoteAddr = "203.0.113.10:12345"
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("req %d status = %d, want 200", i+1, rec.Code)
		}
		if got := rec.Header().Get("X-RateLimit-Limit"); got != "2" {
			t.Errorf("req %d X-RateLimit-Limit = %q, want 2", i+1, got)
		}
		if got := rec.Header().Get("X-RateLimit-Remaining"); got != strconv.Itoa(1-i) {
			t.Errorf("req %d X-RateLimit-Remaining = %q, want %d", i+1, got, 1-i)
		}
		if got := rec.Header().Get("X-RateLimit-Reset"); got == "" {
			t.Errorf("req %d missing X-RateLimit-Reset header", i+1)
		}
		if got := rec.Header().Get("Retry-After"); got != "" {
			t.Errorf("req %d unexpected Retry-After = %q on 200 response", i+1, got)
		}
	}

	// 3rd request is rejected with 429 and Retry-After >= 1.
	req := httptest.NewRequest(http.MethodGet, "/api/items", nil)
	req.RemoteAddr = "203.0.113.10:12345"
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)

	if rec.Code != http.StatusTooManyRequests {
		t.Fatalf("3rd req status = %d, want 429", rec.Code)
	}
	if got := rec.Header().Get("X-RateLimit-Remaining"); got != "0" {
		t.Errorf("3rd req X-RateLimit-Remaining = %q, want 0", got)
	}
	retryAfter, err := strconv.Atoi(rec.Header().Get("Retry-After"))
	if err != nil || retryAfter < 1 {
		t.Errorf("3rd req Retry-After = %q, want integer >= 1", rec.Header().Get("Retry-After"))
	}
}

func TestMiddlewareFailOpenAndFailClosed(t *testing.T) {
	backendErr := failingLimiter{err: errors.New("redis down")}

	t.Run("DefaultFailOpen", func(t *testing.T) {
		h := middleware.New(backendErr)(okHandler())
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/", nil))
		if rec.Code != http.StatusOK {
			t.Fatalf("default fail-open status = %d, want 200", rec.Code)
		}
	})

	t.Run("ExplicitFailOpen", func(t *testing.T) {
		h := middleware.New(backendErr, middleware.WithFailOpen())(okHandler())
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/", nil))
		if rec.Code != http.StatusOK {
			t.Fatalf("fail-open status = %d, want 200", rec.Code)
		}
	})

	t.Run("FailClosed", func(t *testing.T) {
		h := middleware.New(backendErr, middleware.WithFailClosed())(okHandler())
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/", nil))
		if rec.Code != http.StatusServiceUnavailable {
			t.Fatalf("fail-closed status = %d, want 503", rec.Code)
		}
	})
}

func TestMiddlewareTrustedProxiesAndSpoofing(t *testing.T) {
	fc := clock.NewFake(time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC))

	t.Run("UntrustedIgnoresXFF", func(t *testing.T) {
		lim, err := memory.NewTokenBucket(ratelimit.PerMinute(1), ratelimit.WithClock(fc))
		if err != nil {
			t.Fatalf("NewTokenBucket() error = %v", err)
		}
		defer func() { _ = lim.Close() }()

		h := middleware.New(lim)(okHandler())

		// Attacker tries to spoof X-Forwarded-For from an untrusted IP.
		req1 := httptest.NewRequest(http.MethodGet, "/", nil)
		req1.RemoteAddr = "198.51.100.5:4000"
		req1.Header.Set("X-Forwarded-For", "1.1.1.1")
		rec1 := httptest.NewRecorder()
		h.ServeHTTP(rec1, req1)
		if rec1.Code != http.StatusOK {
			t.Fatalf("req1 status = %d, want 200", rec1.Code)
		}

		// Second request with a different spoofed XFF still hits the same RemoteAddr bucket -> 429.
		req2 := httptest.NewRequest(http.MethodGet, "/", nil)
		req2.RemoteAddr = "198.51.100.5:4001"
		req2.Header.Set("X-Forwarded-For", "2.2.2.2")
		rec2 := httptest.NewRecorder()
		h.ServeHTTP(rec2, req2)
		if rec2.Code != http.StatusTooManyRequests {
			t.Fatalf("req2 status = %d, want 429 (spoofed XFF must be ignored)", rec2.Code)
		}
	})

	t.Run("TrustedProxyUsesRightmostUntrustedXFF", func(t *testing.T) {
		lim, err := memory.NewTokenBucket(ratelimit.PerMinute(1), ratelimit.WithClock(fc))
		if err != nil {
			t.Fatalf("NewTokenBucket() error = %v", err)
		}
		defer func() { _ = lim.Close() }()

		h := middleware.New(lim, middleware.WithTrustedProxies("10.0.0.0/8", "127.0.0.1"))(okHandler())

		// Client A behind trusted proxy 10.0.0.2 (with spoofed leftmost IP 9.9.9.9).
		req1 := httptest.NewRequest(http.MethodGet, "/", nil)
		req1.RemoteAddr = "10.0.0.2:8080"
		req1.Header.Set("X-Forwarded-For", "9.9.9.9, 203.0.113.1, 10.0.0.1")
		rec1 := httptest.NewRecorder()
		h.ServeHTTP(rec1, req1)
		if rec1.Code != http.StatusOK {
			t.Fatalf("client A req1 status = %d, want 200", rec1.Code)
		}

		// Same client A (203.0.113.1) tries spoofing a different leftmost IP -> still 429.
		req2 := httptest.NewRequest(http.MethodGet, "/", nil)
		req2.RemoteAddr = "10.0.0.2:8081"
		req2.Header.Set("X-Forwarded-For", "8.8.8.8, 203.0.113.1, 10.0.0.1")
		rec2 := httptest.NewRecorder()
		h.ServeHTTP(rec2, req2)
		if rec2.Code != http.StatusTooManyRequests {
			t.Fatalf("client A req2 status = %d, want 429", rec2.Code)
		}

		// Distinct client B (203.0.113.2) behind the same proxy -> allowed.
		req3 := httptest.NewRequest(http.MethodGet, "/", nil)
		req3.RemoteAddr = "10.0.0.2:8082"
		req3.Header.Set("X-Forwarded-For", "203.0.113.2")
		rec3 := httptest.NewRecorder()
		h.ServeHTTP(rec3, req3)
		if rec3.Code != http.StatusOK {
			t.Fatalf("client B req3 status = %d, want 200", rec3.Code)
		}
	})
}

func TestMiddlewareCustomKeyFuncAndSkipPaths(t *testing.T) {
	fc := clock.NewFake(time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC))
	lim, err := memory.NewTokenBucket(ratelimit.PerMinute(1), ratelimit.WithClock(fc))
	if err != nil {
		t.Fatalf("NewTokenBucket() error = %v", err)
	}
	defer func() { _ = lim.Close() }()

	h := middleware.New(
		lim,
		middleware.WithKeyFunc(func(r *http.Request) string {
			return r.Header.Get("X-API-Key")
		}),
		middleware.WithSkipPaths("/healthz"),
	)(okHandler())

	// /healthz always bypasses rate limiting.
	for range 5 {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/healthz", nil))
		if rec.Code != http.StatusOK {
			t.Fatalf("/healthz status = %d, want 200", rec.Code)
		}
	}

	// API key "pro-1" gets 1 allowed then 429; "pro-2" is independent.
	req1 := httptest.NewRequest(http.MethodGet, "/api", nil)
	req1.Header.Set("X-API-Key", "pro-1")
	rec1 := httptest.NewRecorder()
	h.ServeHTTP(rec1, req1)
	if rec1.Code != http.StatusOK {
		t.Fatalf("pro-1 req1 status = %d, want 200", rec1.Code)
	}

	rec2 := httptest.NewRecorder()
	h.ServeHTTP(rec2, req1)
	if rec2.Code != http.StatusTooManyRequests {
		t.Fatalf("pro-1 req2 status = %d, want 429", rec2.Code)
	}

	req3 := httptest.NewRequest(http.MethodGet, "/api", nil)
	req3.Header.Set("X-API-Key", "pro-2")
	rec3 := httptest.NewRecorder()
	h.ServeHTTP(rec3, req3)
	if rec3.Code != http.StatusOK {
		t.Fatalf("pro-2 req3 status = %d, want 200", rec3.Code)
	}
}
