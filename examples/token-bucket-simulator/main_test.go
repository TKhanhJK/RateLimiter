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
		if !strings.Contains(rec.Body.String(), "Token Bucket Algorithm Simulator") {
			t.Errorf("GET / missing expected title")
		}
	})

	t.Run("engine module served", func(t *testing.T) {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/engine/tokenBucketEngine.js", nil))
		if rec.Code != http.StatusOK {
			t.Fatalf("GET /engine/tokenBucketEngine.js status = %d, want 200", rec.Code)
		}
	})
}
