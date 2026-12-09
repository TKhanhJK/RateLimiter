// Package middleware provides a net/http rate limiting middleware with
// configurable key extraction, trusted proxy handling, standard 429 headers,
// skip paths, and fail-open/fail-closed behavior.
package middleware

import (
	"math"
	"net"
	"net/http"
	"net/netip"
	"strconv"
	"strings"

	ratelimit "github.com/TKhanhJK/RateLimiter"
	"github.com/TKhanhJK/RateLimiter/internal/clock"
)

// KeyFunc extracts the rate-limiting key (such as client IP, API key, or user ID)
// from an incoming HTTP request.
type KeyFunc func(r *http.Request) string

// Option configures the HTTP rate limiting middleware.
type Option func(*options)

type options struct {
	keyFunc        KeyFunc
	trustedProxies []netip.Prefix
	failClosed     bool
	skipPaths      map[string]struct{}
	onRejected     http.HandlerFunc
	clk            ratelimit.Clock
}

// WithKeyFunc sets a custom function to extract the rate-limit key from each request.
// If nil or unset, the middleware extracts the client IP from RemoteAddr (honoring
// X-Forwarded-For only when trusted proxies are configured).
func WithKeyFunc(fn KeyFunc) Option {
	return func(o *options) {
		if fn != nil {
			o.keyFunc = fn
		}
	}
}

// WithTrustedProxies configures proxy IP addresses or CIDRs (e.g. "127.0.0.1", "10.0.0.0/8")
// whose X-Forwarded-For headers are trusted by the default IP key extractor.
// Invalid entries are ignored.
func WithTrustedProxies(cidrsOrIPs ...string) Option {
	return func(o *options) {
		for _, raw := range cidrsOrIPs {
			s := strings.TrimSpace(raw)
			if s == "" {
				continue
			}
			if prefix, err := netip.ParsePrefix(s); err == nil {
				o.trustedProxies = append(o.trustedProxies, prefix)
				continue
			}
			if addr, err := netip.ParseAddr(s); err == nil {
				o.trustedProxies = append(o.trustedProxies, netip.PrefixFrom(addr, addr.BitLen()))
			}
		}
	}
}

// WithFailOpen allows requests through when the limiter backend returns an error.
// This is the default behavior, prioritizing availability over strict enforcement.
func WithFailOpen() Option {
	return func(o *options) {
		o.failClosed = false
	}
}

// WithFailClosed rejects requests with HTTP 503 Service Unavailable when the
// limiter backend returns an error.
func WithFailClosed() Option {
	return func(o *options) {
		o.failClosed = true
	}
}

// WithSkipPaths configures exact URL paths (such as "/healthz") that bypass rate limiting.
func WithSkipPaths(paths ...string) Option {
	return func(o *options) {
		if o.skipPaths == nil {
			o.skipPaths = make(map[string]struct{}, len(paths))
		}
		for _, p := range paths {
			if p != "" {
				o.skipPaths[p] = struct{}{}
			}
		}
	}
}

// WithOnRejected overrides the HTTP response written when a request is rate-limited.
// Standard rate-limit headers (including Retry-After) are already set before this handler runs.
func WithOnRejected(fn http.HandlerFunc) Option {
	return func(o *options) {
		if fn != nil {
			o.onRejected = fn
		}
	}
}

// WithClock overrides the clock used to compute the X-RateLimit-Reset Unix timestamp header.
func WithClock(c ratelimit.Clock) Option {
	return func(o *options) {
		if c != nil {
			o.clk = c
		}
	}
}

// New returns a net/http middleware that enforces limiter on incoming requests.
func New(limiter ratelimit.Limiter, opts ...Option) func(http.Handler) http.Handler {
	cfg := options{
		clk: clock.Real{},
	}
	for _, opt := range opts {
		if opt != nil {
			opt(&cfg)
		}
	}

	keyFn := cfg.keyFunc
	if keyFn == nil {
		keyFn = func(r *http.Request) string {
			return ClientIP(r, cfg.trustedProxies)
		}
	}

	onRejected := cfg.onRejected
	if onRejected == nil {
		onRejected = defaultOnRejected
	}

	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if _, skip := cfg.skipPaths[r.URL.Path]; skip {
				next.ServeHTTP(w, r)
				return
			}

			key := keyFn(r)
			res, err := limiter.Allow(r.Context(), key)
			if err != nil {
				if cfg.failClosed {
					http.Error(w, http.StatusText(http.StatusServiceUnavailable), http.StatusServiceUnavailable)
					return
				}
				next.ServeHTTP(w, r)
				return
			}

			resetUnix := cfg.clk.Now().Add(res.ResetAfter).Unix()
			w.Header().Set("X-RateLimit-Limit", strconv.Itoa(res.Limit))
			w.Header().Set("X-RateLimit-Remaining", strconv.Itoa(res.Remaining))
			w.Header().Set("X-RateLimit-Reset", strconv.FormatInt(resetUnix, 10))

			if !res.Allowed {
				retrySec := max(int(math.Ceil(res.RetryAfter.Seconds())), 1)
				w.Header().Set("Retry-After", strconv.Itoa(retrySec))
				onRejected(w, r)
				return
			}

			next.ServeHTTP(w, r)
		})
	}
}

func defaultOnRejected(w http.ResponseWriter, _ *http.Request) {
	http.Error(w, http.StatusText(http.StatusTooManyRequests), http.StatusTooManyRequests)
}

// ClientIP extracts the client IP from r.RemoteAddr. It inspects X-Forwarded-For
// only when the immediate peer IP belongs to trustedProxies, returning the rightmost
// untrusted IP to prevent header spoofing.
func ClientIP(r *http.Request, trustedProxies []netip.Prefix) string {
	remoteIP := stripPort(r.RemoteAddr)
	if len(trustedProxies) == 0 {
		return remoteIP
	}

	peerAddr, err := netip.ParseAddr(remoteIP)
	if err != nil || !isTrusted(peerAddr, trustedProxies) {
		return remoteIP
	}

	xff := r.Header.Get("X-Forwarded-For")
	if xff == "" {
		return remoteIP
	}

	parts := strings.Split(xff, ",")
	for i := len(parts) - 1; i >= 0; i-- {
		candidate := strings.TrimSpace(parts[i])
		addr, err := netip.ParseAddr(candidate)
		if err != nil {
			continue
		}
		if !isTrusted(addr, trustedProxies) {
			return addr.String()
		}
	}

	return remoteIP
}

func isTrusted(addr netip.Addr, prefixes []netip.Prefix) bool {
	addr = addr.Unmap()
	for _, p := range prefixes {
		if p.Contains(addr) {
			return true
		}
	}
	return false
}

func stripPort(addr string) string {
	host, _, err := net.SplitHostPort(addr)
	if err != nil {
		return strings.TrimSpace(addr)
	}
	return host
}
