package main

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	ratelimit "github.com/TKhanhJK/RateLimiter"
	"github.com/TKhanhJK/RateLimiter/internal/clock"
)

func TestTieredAPILimits(t *testing.T) {
	fc := clock.NewFake(time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC))
	h, cleanup, err := newTieredHandler(ratelimit.WithClock(fc))
	if err != nil {
		t.Fatalf("newTieredHandler() error = %v", err)
	}
	defer cleanup()

	// Anonymous: 10/min -> 11th request gets 429.
	for i := range 10 {
		req := httptest.NewRequest(http.MethodGet, "/api/data", nil)
		req.RemoteAddr = "198.51.100.1:1000"
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("anon req %d status = %d, want 200", i+1, rec.Code)
		}
		if got := rec.Header().Get("X-RateLimit-Limit"); got != "10" {
			t.Fatalf("anon X-RateLimit-Limit = %q, want 10", got)
		}
	}
	req11 := httptest.NewRequest(http.MethodGet, "/api/data", nil)
	req11.RemoteAddr = "198.51.100.1:1000"
	rec11 := httptest.NewRecorder()
	h.ServeHTTP(rec11, req11)
	if rec11.Code != http.StatusTooManyRequests {
		t.Fatalf("anon 11th req status = %d, want 429", rec11.Code)
	}

	// Free tier: 60/min.
	freeReq := httptest.NewRequest(http.MethodGet, "/api/data", nil)
	freeReq.Header.Set("X-API-Key", "free-alice")
	freeRec := httptest.NewRecorder()
	h.ServeHTTP(freeRec, freeReq)
	if freeRec.Code != http.StatusOK || freeRec.Header().Get("X-RateLimit-Limit") != "60" {
		t.Fatalf("free tier got code=%d limit=%q, want 200 and 60", freeRec.Code, freeRec.Header().Get("X-RateLimit-Limit"))
	}

	// Pro tier: 600/min.
	proReq := httptest.NewRequest(http.MethodGet, "/api/data", nil)
	proReq.Header.Set("X-API-Key", "pro-bob")
	proRec := httptest.NewRecorder()
	h.ServeHTTP(proRec, proReq)
	if proRec.Code != http.StatusOK || proRec.Header().Get("X-RateLimit-Limit") != "600" {
		t.Fatalf("pro tier got code=%d limit=%q, want 200 and 600", proRec.Code, proRec.Header().Get("X-RateLimit-Limit"))
	}

	// Health check bypasses rate limiting.
	hRec := httptest.NewRecorder()
	h.ServeHTTP(hRec, httptest.NewRequest(http.MethodGet, "/healthz", nil))
	if hRec.Code != http.StatusOK {
		t.Fatalf("/healthz status = %d, want 200", hRec.Code)
	}
}
