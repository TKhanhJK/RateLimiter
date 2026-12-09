package benchmarks_test

import (
	"context"
	"fmt"
	"sync/atomic"
	"testing"

	ratelimit "github.com/TKhanhJK/RateLimiter"
	"github.com/TKhanhJK/RateLimiter/memory"
)

type limiterFactory struct {
	name string
	new  func(rate ratelimit.Rate) (ratelimit.Limiter, func() error, error)
}

func memoryFactories() []limiterFactory {
	return []limiterFactory{
		{
			name: "FixedWindow",
			new: func(rate ratelimit.Rate) (ratelimit.Limiter, func() error, error) {
				l, err := memory.NewFixedWindow(rate)
				if err != nil {
					return nil, nil, err
				}
				return l, l.Close, nil
			},
		},
		{
			name: "TokenBucket",
			new: func(rate ratelimit.Rate) (ratelimit.Limiter, func() error, error) {
				l, err := memory.NewTokenBucket(rate)
				if err != nil {
					return nil, nil, err
				}
				return l, l.Close, nil
			},
		},
		{
			name: "SlidingWindowCounter",
			new: func(rate ratelimit.Rate) (ratelimit.Limiter, func() error, error) {
				l, err := memory.NewSlidingWindowCounter(rate)
				if err != nil {
					return nil, nil, err
				}
				return l, l.Close, nil
			},
		},
	}
}

func makeKeys(n int) []string {
	keys := make([]string, n)
	for i := range n {
		keys[i] = fmt.Sprintf("client:%d", i)
	}
	return keys
}

func BenchmarkMemoryAlgorithms(b *testing.B) {
	keyCounts := []int{1, 1_000, 100_000}
	parallelisms := []int{1, 4, 16}
	rate := ratelimit.PerSecond(1_000_000)
	ctx := context.Background()

	for _, f := range memoryFactories() {
		b.Run(f.name, func(b *testing.B) {
			for _, kc := range keyCounts {
				keys := makeKeys(kc)
				b.Run(fmt.Sprintf("Keys_%d", kc), func(b *testing.B) {
					b.Run("Serial", func(b *testing.B) {
						lim, closeFn, err := f.new(rate)
						if err != nil {
							b.Fatal(err)
						}
						defer func() { _ = closeFn() }()

						// Warm up key entries so we measure steady-state Allow performance.
						for _, k := range keys {
							_, _ = lim.Allow(ctx, k)
						}

						b.ReportAllocs()
						b.ResetTimer()
						for i := 0; i < b.N; i++ {
							_, _ = lim.Allow(ctx, keys[i%kc])
						}
					})

					for _, p := range parallelisms {
						b.Run(fmt.Sprintf("Parallel_%d", p), func(b *testing.B) {
							lim, closeFn, err := f.new(rate)
							if err != nil {
								b.Fatal(err)
							}
							defer func() { _ = closeFn() }()

							for _, k := range keys {
								_, _ = lim.Allow(ctx, k)
							}

							var workerID atomic.Uint64
							b.SetParallelism(p)
							b.ReportAllocs()
							b.ResetTimer()
							b.RunParallel(func(pb *testing.PB) {
								idx := int(workerID.Add(1) * 997)
								for pb.Next() {
									_, _ = lim.Allow(ctx, keys[idx%kc])
									idx++
								}
							})
						})
					}
				})
			}
		})
	}
}
