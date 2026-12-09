// Package memory provides concurrency-safe, sharded in-memory rate limiter implementations.
package memory

import (
	"sync"
	"sync/atomic"
	"time"

	ratelimit "github.com/TKhanhJK/RateLimiter"
)

type entry[T any] struct {
	value     T
	expiresAt time.Time
}

type shard[T any] struct {
	mu    sync.Mutex
	items map[string]*entry[T]
}

// shardedStore partitions key state across N independently locked shards
// and runs a single background goroutine to evict expired keys.
type shardedStore[T any] struct {
	shards    []shard[T]
	clk       ratelimit.Clock
	keyTTL    time.Duration
	closed    atomic.Bool
	closeOnce sync.Once
	stopCh    chan struct{}
	doneCh    chan struct{}
}

func newShardedStore[T any](numShards int, clk ratelimit.Clock, keyTTL, cleanupInterval time.Duration) *shardedStore[T] {
	if numShards <= 0 {
		numShards = ratelimit.DefaultShards
	}
	if cleanupInterval <= 0 {
		cleanupInterval = ratelimit.DefaultCleanupInterval
	}

	shards := make([]shard[T], numShards)
	for i := range shards {
		shards[i].items = make(map[string]*entry[T])
	}

	s := &shardedStore[T]{
		shards: shards,
		clk:    clk,
		keyTTL: keyTTL,
		stopCh: make(chan struct{}),
		doneCh: make(chan struct{}),
	}

	go s.cleanupLoop(cleanupInterval)
	return s
}

func (s *shardedStore[T]) cleanupLoop(interval time.Duration) {
	defer close(s.doneCh)
	ticker := time.NewTicker(interval)
	defer ticker.Stop()

	for {
		select {
		case <-s.stopCh:
			return
		case <-ticker.C:
			s.sweep(s.clk.Now())
		}
	}
}

func (s *shardedStore[T]) shardFor(key string) *shard[T] {
	idx := fnv32a(key) % uint32(len(s.shards))
	return &s.shards[idx]
}

// withEntry acquires the shard lock for key, resets the entry if missing or expired,
// executes fn with a pointer to the entry's value, and refreshes the entry's TTL.
func (s *shardedStore[T]) withEntry(key string, now time.Time, fn func(val *T, existed bool)) {
	sh := s.shardFor(key)
	sh.mu.Lock()
	defer sh.mu.Unlock()

	e, ok := sh.items[key]
	switch {
	case !ok:
		e = &entry[T]{}
		sh.items[key] = e
		fn(&e.value, false)
	case !now.Before(e.expiresAt):
		var zero T
		e.value = zero
		fn(&e.value, false)
	default:
		fn(&e.value, true)
	}
	e.expiresAt = now.Add(s.keyTTL)
}

// sweep removes all expired entries across every shard, locking one shard at a time.
func (s *shardedStore[T]) sweep(now time.Time) {
	for i := range s.shards {
		sh := &s.shards[i]
		sh.mu.Lock()
		for k, e := range sh.items {
			if !now.Before(e.expiresAt) {
				delete(sh.items, k)
			}
		}
		sh.mu.Unlock()
	}
}

func (s *shardedStore[T]) len() int {
	total := 0
	for i := range s.shards {
		sh := &s.shards[i]
		sh.mu.Lock()
		total += len(sh.items)
		sh.mu.Unlock()
	}
	return total
}

func (s *shardedStore[T]) isClosed() bool {
	return s.closed.Load()
}

func (s *shardedStore[T]) close() error {
	s.closeOnce.Do(func() {
		s.closed.Store(true)
		close(s.stopCh)
		<-s.doneCh
	})
	return nil
}

// fnv32a computes a 32-bit FNV-1a hash of s without heap allocations.
func fnv32a(s string) uint32 {
	const (
		offset32 = 2166136261
		prime32  = 16777619
	)
	var h uint32 = offset32
	for i := 0; i < len(s); i++ {
		h ^= uint32(s[i])
		h *= prime32
	}
	return h
}
