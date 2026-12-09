# Benchmark Results

Measured with:
```bash
go test -bench=. -benchmem -benchtime=1s ./benchmarks/...
```

- **Environment**: `windows/amd64`, Go `1.27.4`, `13th Gen Intel(R) Core(TM) i7-13650HX` (20 logical CPUs), default `32` shards.
- **Steady-state allocations**: `0 B/op`, `0 allocs/op` across all algorithms, key counts, and parallelism levels.

## Summary Table

| Algorithm | Keys | Mode | ns/op | Throughput (M ops/s) | B/op | allocs/op |
| --- | ---: | --- | ---: | ---: | ---: | ---: |
| **FixedWindow** | 1 | Serial | 163.8 | 6.11 | 0 | 0 |
| **FixedWindow** | 1 | Parallel (1×P) | 213.1 | 4.69 | 0 | 0 |
| **FixedWindow** | 1 | Parallel (4×P) | 223.4 | 4.48 | 0 | 0 |
| **FixedWindow** | 1 | Parallel (16×P) | 206.5 | 4.84 | 0 | 0 |
| **FixedWindow** | 1,000 | Serial | 200.0 | 5.00 | 0 | 0 |
| **FixedWindow** | 1,000 | Parallel (1×P) | 36.33 | 27.53 | 0 | 0 |
| **FixedWindow** | 1,000 | Parallel (4×P) | 35.29 | 28.34 | 0 | 0 |
| **FixedWindow** | 1,000 | Parallel (16×P) | 34.40 | 29.07 | 0 | 0 |
| **FixedWindow** | 100,000 | Serial | 282.2 | 3.54 | 0 | 0 |
| **FixedWindow** | 100,000 | Parallel (1×P) | 42.55 | 23.50 | 0 | 0 |
| **FixedWindow** | 100,000 | Parallel (4×P) | 38.91 | 25.70 | 0 | 0 |
| **FixedWindow** | 100,000 | Parallel (16×P) | 40.69 | 24.58 | 0 | 0 |
| **TokenBucket** | 1 | Serial | 101.4 | 9.86 | 0 | 0 |
| **TokenBucket** | 1 | Parallel (1×P) | 178.3 | 5.61 | 0 | 0 |
| **TokenBucket** | 1 | Parallel (4×P) | 176.2 | 5.68 | 0 | 0 |
| **TokenBucket** | 1 | Parallel (16×P) | 181.6 | 5.51 | 0 | 0 |
| **TokenBucket** | 1,000 | Serial | 175.0 | 5.71 | 0 | 0 |
| **TokenBucket** | 1,000 | Parallel (1×P) | 34.45 | 29.03 | 0 | 0 |
| **TokenBucket** | 1,000 | Parallel (4×P) | 34.46 | 29.02 | 0 | 0 |
| **TokenBucket** | 1,000 | Parallel (16×P) | 36.63 | 27.30 | 0 | 0 |
| **TokenBucket** | 100,000 | Serial | 303.3 | 3.30 | 0 | 0 |
| **TokenBucket** | 100,000 | Parallel (1×P) | 40.87 | 24.47 | 0 | 0 |
| **TokenBucket** | 100,000 | Parallel (4×P) | 41.04 | 24.37 | 0 | 0 |
| **TokenBucket** | 100,000 | Parallel (16×P) | 42.39 | 23.59 | 0 | 0 |
| **SlidingWindowCounter** | 1 | Serial | 165.9 | 6.03 | 0 | 0 |
| **SlidingWindowCounter** | 1 | Parallel (1×P) | 217.3 | 4.60 | 0 | 0 |
| **SlidingWindowCounter** | 1 | Parallel (4×P) | 229.1 | 4.36 | 0 | 0 |
| **SlidingWindowCounter** | 1 | Parallel (16×P) | 221.9 | 4.51 | 0 | 0 |
| **SlidingWindowCounter** | 1,000 | Serial | 175.6 | 5.69 | 0 | 0 |
| **SlidingWindowCounter** | 1,000 | Parallel (1×P) | 35.15 | 28.45 | 0 | 0 |
| **SlidingWindowCounter** | 1,000 | Parallel (4×P) | 36.14 | 27.67 | 0 | 0 |
| **SlidingWindowCounter** | 1,000 | Parallel (16×P) | 36.16 | 27.65 | 0 | 0 |
| **SlidingWindowCounter** | 100,000 | Serial | 325.5 | 3.07 | 0 | 0 |
| **SlidingWindowCounter** | 100,000 | Parallel (1×P) | 43.93 | 22.76 | 0 | 0 |
| **SlidingWindowCounter** | 100,000 | Parallel (4×P) | 41.97 | 23.83 | 0 | 0 |
| **SlidingWindowCounter** | 100,000 | Parallel (16×P) | 41.21 | 24.27 | 0 | 0 |

## Key Observations
1. **Zero allocations**: Every hot-path `Allow()` call allocates `0 B` (`0 allocs/op`) thanks to zero-allocation FNV-1a hashing and in-place entry reuse.
2. **Sharding scales under contention**: On 1 hot key, parallel calls contend on a single shard mutex (~176–229 ns/op). Across 1,000–100,000 keys distributed over 32 shards, throughput jumps to **~24–29M ops/s** (~34–44 ns/op).
3. **Sliding Window Counter matches Token Bucket speed**: Eliminating Fixed Window's 2× boundary burst adds virtually zero runtime overhead (~35–42 ns/op parallel, 0 allocs).
