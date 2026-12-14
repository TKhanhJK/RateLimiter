package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestSimulatorRoutes(t *testing.T) {
	h, err := newHandler()
	if err != nil {
		t.Fatalf("newHandler() error = %v", err)
	}

	t.Run("healthz", func(t *testing.T) {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/healthz", nil))
		if rec.Code != http.StatusOK {
			t.Fatalf("GET /healthz status = %d, want 200", rec.Code)
		}
		if !strings.Contains(rec.Body.String(), `"status":"ok"`) {
			t.Errorf("GET /healthz body = %q, want status ok", rec.Body.String())
		}
	})

	t.Run("index html", func(t *testing.T) {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/", nil))
		if rec.Code != http.StatusOK {
			t.Fatalf("GET / status = %d, want 200", rec.Code)
		}
		body := rec.Body.String()
		if !strings.Contains(body, "Sliding Window Counter Simulator") {
			t.Errorf("GET / missing Sliding Window Counter title")
		}
		if !strings.Contains(body, "Token Bucket") {
			t.Errorf("GET / missing Token Bucket algorithm switcher")
		}
	})

	t.Run("engine module served", func(t *testing.T) {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/engine/slidingWindowEngine.js", nil))
		if rec.Code != http.StatusOK {
			t.Fatalf("GET /engine/slidingWindowEngine.js status = %d, want 200", rec.Code)
		}
	})

	t.Run("token bucket view served", func(t *testing.T) {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/token-bucket/", nil))
		if rec.Code != http.StatusOK {
			t.Fatalf("GET /token-bucket/ status = %d, want 200", rec.Code)
		}
		if !strings.Contains(rec.Body.String(), "Token Bucket Algorithm Simulator") {
			t.Errorf("GET /token-bucket/ missing expected title")
		}
	})
}
