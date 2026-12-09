-- Atomic Token Bucket (lazy refill) using Redis server TIME.
-- KEYS[1]: rate limit key (rl:{prefix}:{key})
-- ARGV[1]: burst capacity (float)
-- ARGV[2]: refill rate in tokens per millisecond (float)
-- ARGV[3]: requested tokens n (int)
-- ARGV[4]: key TTL in milliseconds (int)
-- Returns: {allowed (0|1), remaining (int), retry_after_ms (int), reset_after_ms (int)}

if redis.replicate_commands then
    redis.replicate_commands()
end

local key = KEYS[1]
local burst = tonumber(ARGV[1])
local rate_per_ms = tonumber(ARGV[2])
local requested = tonumber(ARGV[3])
local ttl_ms = tonumber(ARGV[4])
local eps = 1e-9

local t = redis.call('TIME')
local now_ms = tonumber(t[1]) * 1000.0 + tonumber(t[2]) / 1000.0

local data = redis.call('HMGET', key, 'tokens', 'last_ms')
local tokens = burst
local last_ms = now_ms

if data[1] ~= false and data[2] ~= false then
    tokens = tonumber(data[1])
    last_ms = tonumber(data[2])
    local elapsed = now_ms - last_ms
    if elapsed > 0 then
        tokens = math.min(burst, tokens + elapsed * rate_per_ms)
        last_ms = now_ms
    end
end

local allowed = 0
local retry_ms = 0

if tokens + eps >= requested then
    allowed = 1
    tokens = tokens - requested
    if tokens < 0 then
        tokens = 0
    end
else
    if requested <= burst then
        retry_ms = math.ceil(((requested - tokens) / rate_per_ms) - 1e-6)
        if retry_ms < 1 then
            retry_ms = 1
        end
    end
end

local reset_ms = 0
if burst - tokens > eps then
    reset_ms = math.ceil(((burst - tokens) / rate_per_ms) - 1e-6)
    if reset_ms < 0 then
        reset_ms = 0
    end
end

redis.call('HSET', key, 'tokens', string.format('%.17g', tokens), 'last_ms', string.format('%.17g', last_ms))
redis.call('PEXPIRE', key, ttl_ms)

local remaining = math.floor(tokens + eps)
if remaining < 0 then
    remaining = 0
end

return {allowed, remaining, retry_ms, reset_ms}
