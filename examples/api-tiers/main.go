// Command api-tiers demonstrates per-tier API rate limiting:
// Anonymous (10/min by IP), Free (60/min by X-API-Key), and Pro (600/min by X-API-Key).
package main

import (
	"encoding/json"
	"log"
	"net/http"
	"os"
	"strings"
	"time"

	ratelimit "github.com/TKhanhJK/RateLimiter"
	"github.com/TKhanhJK/RateLimiter/memory"
	"github.com/TKhanhJK/RateLimiter/middleware"
)

func newTieredHandler(opts ...ratelimit.Option) (http.Handler, func(), error) {
	anonLim, err := memory.NewSlidingWindowCounter(ratelimit.PerMinute(10), opts...)
	if err != nil {
		return nil, nil, err
	}
	freeLim, err := memory.NewTokenBucket(ratelimit.PerMinute(60), opts...)
	if err != nil {
		_ = anonLim.Close()
		return nil, nil, err
	}
	proLim, err := memory.NewTokenBucket(ratelimit.PerMinute(600), opts...)
	if err != nil {
		_ = anonLim.Close()
		_ = freeLim.Close()
		return nil, nil, err
	}

	apiKeyFunc := func(r *http.Request) string {
		return r.Header.Get("X-API-Key")
	}

	baseHandler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		tier := tierOf(r.Header.Get("X-API-Key"))
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]string{
			"status": "ok",
			"tier":   tier,
		})
	})

	anonHandler := middleware.New(anonLim, middleware.WithSkipPaths("/healthz"))(baseHandler)
	freeHandler := middleware.New(freeLim, middleware.WithKeyFunc(apiKeyFunc), middleware.WithSkipPaths("/healthz"))(baseHandler)
	proHandler := middleware.New(proLim, middleware.WithKeyFunc(apiKeyFunc), middleware.WithSkipPaths("/healthz"))(baseHandler)

	router := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/healthz" {
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte("ok"))
			return
		}
		switch tierOf(r.Header.Get("X-API-Key")) {
		case "pro":
			proHandler.ServeHTTP(w, r)
		case "free":
			freeHandler.ServeHTTP(w, r)
		default:
			anonHandler.ServeHTTP(w, r)
		}
	})

	cleanup := func() {
		_ = anonLim.Close()
		_ = freeLim.Close()
		_ = proLim.Close()
	}
	return router, cleanup, nil
}

func tierOf(apiKey string) string {
	switch {
	case strings.HasPrefix(apiKey, "pro-"):
		return "pro"
	case strings.HasPrefix(apiKey, "free-"):
		return "free"
	default:
		return "anonymous"
	}
}

func run() error {
	port := os.Getenv("PORT")
	if port == "" {
		port = "8081"
	}

	h, cleanup, err := newTieredHandler()
	if err != nil {
		return err
	}
	defer cleanup()

	srv := &http.Server{
		Addr:              ":" + port,
		Handler:           h,
		ReadHeaderTimeout: 5 * time.Second,
	}

	log.Printf("API Tiers demo listening on http://localhost:%s", port)
	return srv.ListenAndServe()
}

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}
