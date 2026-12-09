// Command dashboard runs a live comparison server for Token Bucket vs Sliding Window Counter
// with Server-Sent Events and an embedded Dark Ops frontend featuring real-world client devices.
package main

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"strconv"
	"sync"
	"time"

	ratelimit "github.com/TKhanhJK/RateLimiter"
	"github.com/TKhanhJK/RateLimiter/memory"
	rlredis "github.com/TKhanhJK/RateLimiter/redis"
	goredis "github.com/redis/go-redis/v9"
)

//go:embed index.html
var indexHTML []byte

type hitEvent struct {
	Time         string `json:"time"`
	Limiter      string `json:"limiter"`
	Device       string `json:"device"`
	Key          string `json:"key"`
	Allowed      bool   `json:"allowed"`
	Remaining    int    `json:"remaining"`
	Limit        int    `json:"limit"`
	RetryAfterMs int64  `json:"retryAfterMs"`
	Instance     string `json:"instance"`
}

type sseHub struct {
	mu      sync.RWMutex
	clients map[chan hitEvent]struct{}
}

func newSSEHub() *sseHub {
	return &sseHub{clients: make(map[chan hitEvent]struct{})}
}

func (h *sseHub) subscribe() chan hitEvent {
	ch := make(chan hitEvent, 256)
	h.mu.Lock()
	h.clients[ch] = struct{}{}
	h.mu.Unlock()
	return ch
}

func (h *sseHub) unsubscribe(ch chan hitEvent) {
	h.mu.Lock()
	delete(h.clients, ch)
	h.mu.Unlock()
}

func (h *sseHub) publish(ev hitEvent) {
	h.mu.RLock()
	defer h.mu.RUnlock()
	for ch := range h.clients {
		select {
		case ch <- ev:
		default:
		}
	}
}

type app struct {
	tb       ratelimit.Limiter
	sw       ratelimit.Limiter
	hub      *sseHub
	backend  string
	instance string
}

func (a *app) routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, _ = w.Write(indexHTML)
	})
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]string{
			"status":   "ok",
			"backend":  a.backend,
			"instance": a.instance,
		})
	})
	mux.HandleFunc("POST /api/hit", a.handleHit)
	mux.HandleFunc("GET /events", a.handleEvents)
	return mux
}

func sanitizeDevice(raw string) string {
	switch raw {
	case "phone", "laptop", "bot":
		return raw
	default:
		return "laptop"
	}
}

func (a *app) handleHit(w http.ResponseWriter, r *http.Request) {
	key := r.URL.Query().Get("key")
	if key == "" {
		key = "shared-api"
	}
	device := sanitizeDevice(r.URL.Query().Get("device"))
	target := r.URL.Query().Get("limiter") // "", "both", "token_bucket", or "sliding_window"
	runTB := target == "" || target == "both" || target == "token_bucket"
	runSW := target == "" || target == "both" || target == "sliding_window"

	count := 1
	if raw := r.URL.Query().Get("count"); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n > 0 {
			count = min(n, 100)
		}
	}

	var tbAllowed, swAllowed int
	now := time.Now().UTC().Format(time.RFC3339Nano)

	for range count {
		if runTB {
			tbRes, err := a.tb.Allow(r.Context(), key)
			if err != nil {
				http.Error(w, err.Error(), http.StatusInternalServerError)
				return
			}
			if tbRes.Allowed {
				tbAllowed++
			}
			a.hub.publish(hitEvent{
				Time:         now,
				Limiter:      "token_bucket",
				Device:       device,
				Key:          key,
				Allowed:      tbRes.Allowed,
				Remaining:    tbRes.Remaining,
				Limit:        tbRes.Limit,
				RetryAfterMs: tbRes.RetryAfter.Milliseconds(),
				Instance:     a.instance,
			})
		}

		if runSW {
			swRes, err := a.sw.Allow(r.Context(), key)
			if err != nil {
				http.Error(w, err.Error(), http.StatusInternalServerError)
				return
			}
			if swRes.Allowed {
				swAllowed++
			}
			a.hub.publish(hitEvent{
				Time:         now,
				Limiter:      "sliding_window",
				Device:       device,
				Key:          key,
				Allowed:      swRes.Allowed,
				Remaining:    swRes.Remaining,
				Limit:        swRes.Limit,
				RetryAfterMs: swRes.RetryAfter.Milliseconds(),
				Instance:     a.instance,
			})
		}
	}

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{
		"count":          count,
		"device":         device,
		"key":            key,
		"token_bucket":   tbAllowed,
		"sliding_window": swAllowed,
		"instance":       a.instance,
	})
}

func (a *app) handleEvents(w http.ResponseWriter, r *http.Request) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "streaming unsupported", http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	flusher.Flush()

	ch := a.hub.subscribe()
	defer a.hub.unsubscribe(ch)

	for {
		select {
		case <-r.Context().Done():
			return
		case ev := <-ch:
			data, err := json.Marshal(ev)
			if err != nil {
				continue
			}
			_, _ = fmt.Fprintf(w, "data: %s\n\n", data)
			flusher.Flush()
		}
	}
}

func newApp(redisAddr, instance string) (*app, func(), error) {
	// Real-world scenarios:
	// - Token Bucket: App Feed & Search (10 req / 5s, burst 15) — absorbs initial page load burst.
	// - Sliding Window Counter: Login / OTP Guard (5 attempts / 10s) — blocks boundary brute-force.
	tbRate := ratelimit.Rate{Limit: 10, Window: 5 * time.Second, Burst: 15}
	swRate := ratelimit.Rate{Limit: 5, Window: 10 * time.Second}

	if redisAddr != "" {
		client := goredis.NewClient(&goredis.Options{Addr: redisAddr})
		tb, err := rlredis.NewTokenBucket(client, tbRate, ratelimit.WithKeyPrefix("dash-tb"))
		if err != nil {
			_ = client.Close()
			return nil, nil, err
		}
		sw, err := rlredis.NewSlidingWindowCounter(client, swRate, ratelimit.WithKeyPrefix("dash-sw"))
		if err != nil {
			_ = client.Close()
			return nil, nil, err
		}
		return &app{
			tb:       tb,
			sw:       sw,
			hub:      newSSEHub(),
			backend:  "redis",
			instance: instance,
		}, func() { _ = client.Close() }, nil
	}

	tb, err := memory.NewTokenBucket(tbRate)
	if err != nil {
		return nil, nil, err
	}
	sw, err := memory.NewSlidingWindowCounter(swRate)
	if err != nil {
		_ = tb.Close()
		return nil, nil, err
	}
	return &app{
		tb:       tb,
		sw:       sw,
		hub:      newSSEHub(),
		backend:  "memory",
		instance: instance,
	}, func() { _ = tb.Close(); _ = sw.Close() }, nil
}

func run() error {
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	instance := os.Getenv("INSTANCE_ID")
	if instance == "" {
		instance = "local"
	}

	a, cleanup, err := newApp(os.Getenv("REDIS_ADDR"), instance)
	if err != nil {
		return fmt.Errorf("init dashboard: %w", err)
	}
	defer cleanup()

	srv := &http.Server{
		Addr:              ":" + port,
		Handler:           a.routes(),
		ReadHeaderTimeout: 5 * time.Second,
	}

	log.Printf("Rate Limiter Dashboard (%s) listening on http://localhost:%s", a.backend, port)
	return srv.ListenAndServe()
}

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}
