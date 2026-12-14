// Command sliding-window-simulator serves an interactive educational web application
// that visualizes the Sliding Window Counter rate limiting algorithm with weighted
// previous/current window decay and Fixed Window boundary-burst comparison.
package main

import (
	"embed"
	"fmt"
	"io/fs"
	"log"
	"net/http"
	"os"
	"time"
)

//go:embed web
var webFiles embed.FS

func newHandler() (http.Handler, error) {
	sub, err := fs.Sub(webFiles, "web")
	if err != nil {
		return nil, fmt.Errorf("sub fs web: %w", err)
	}

	fileServer := http.FileServer(http.FS(sub))
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"status":"ok","app":"sliding-window-simulator"}`))
	})
	mux.Handle("/", fileServer)
	return mux, nil
}

func run() error {
	port := os.Getenv("PORT")
	if port == "" {
		port = "8082"
	}

	h, err := newHandler()
	if err != nil {
		return fmt.Errorf("init sliding-window-simulator: %w", err)
	}

	srv := &http.Server{
		Addr:              ":" + port,
		Handler:           h,
		ReadHeaderTimeout: 5 * time.Second,
	}

	log.Printf("Sliding Window Counter Simulator listening on http://localhost:%s", port)
	return srv.ListenAndServe()
}

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}
