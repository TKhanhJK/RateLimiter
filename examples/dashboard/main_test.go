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

	// Burst of 20 requests from bot -> TokenBucket allows 15 (burst), SlidingWindow allows 10 (limit).
	ch := a.hub.subscribe()
	defer a.hub.unsubscribe(ch)

	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/hit?device=bot&key=device:bot&count=20", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("/api/hit status = %d, want 200", rec.Code)
	}

	var resp struct {
		Count         int    `json:"count"`
		Device        string `json:"device"`
		Key           string `json:"key"`
		TokenBucket   int    `json:"token_bucket"`
		SlidingWindow int    `json:"sliding_window"`
	}
	if err := json.NewDecoder(rec.Body).Decode(&resp); err != nil {
		t.Fatalf("decode response error = %v", err)
	}
	if resp.Device != "bot" || resp.Key != "device:bot" {
		t.Errorf("device/key = %q/%q, want bot/device:bot", resp.Device, resp.Key)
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

	// Single-limiter mode: only hits token_bucket when limiter=token_bucket.
	for len(ch) > 0 {
		<-ch
	}
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/hit?limiter=token_bucket&device=phone&key=device:phone&count=2", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("/api/hit token_bucket status = %d, want 200", rec.Code)
	}
	if len(ch) != 2 {
		t.Errorf("single-limiter SSE events = %d, want 2", len(ch))
	}
}
