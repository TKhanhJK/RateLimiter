package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestDashboardHealthAndHit(t *testing.T) {
	a, cleanup, err := newApp("", "test-1")
	if err != nil {
		t.Fatalf("newApp() error = %v", err)
	}
	defer cleanup()

	h := a.routes()

	// Health check
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/healthz", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("/healthz status = %d, want 200", rec.Code)
	}

	// Burst of 20 requests -> TokenBucket allows 15 (burst), SlidingWindow allows 10 (limit).
	ch := a.hub.subscribe()
	defer a.hub.unsubscribe(ch)

	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/hit?count=20", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("/api/hit status = %d, want 200", rec.Code)
	}

	var resp struct {
		Count         int `json:"count"`
		TokenBucket   int `json:"token_bucket"`
		SlidingWindow int `json:"sliding_window"`
	}
	if err := json.NewDecoder(rec.Body).Decode(&resp); err != nil {
		t.Fatalf("decode response error = %v", err)
	}
	if resp.TokenBucket != 15 {
		t.Errorf("token_bucket allowed = %d, want 15", resp.TokenBucket)
	}
	if resp.SlidingWindow != 10 {
		t.Errorf("sliding_window allowed = %d, want 10", resp.SlidingWindow)
	}
	if len(ch) != 40 {
		t.Errorf("SSE events published = %d, want 40", len(ch))
	}
}
