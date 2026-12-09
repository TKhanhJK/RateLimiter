-- Atomic Sliding Window Counter using Redis server TIME.
-- KEYS[1]: rate limit key (rl:{prefix}:{key})
-- ARGV[1]: limit per window (int)
-- ARGV[2]: window duration in milliseconds (int)
-- ARGV[3]: requested count n (int)
-- ARGV[4]: key TTL in milliseconds (int)
-- Returns: {allowed (0|1), remaining (int), retry_after_ms (int), reset_after_ms (int)}

if redis.replicate_commands then
    redis.replicate_commands()
end

local key = KEYS[1]
local limit = tonumber(ARGV[1])
local window_ms = tonumber(ARGV[2])
local requested = tonumber(ARGV[3])
local ttl_ms = tonumber(ARGV[4])
local eps = 1e-9

local t = redis.call('TIME')
local now_ms = tonumber(t[1]) * 1000.0 + tonumber(t[2]) / 1000.0

local current_win = math.floor(now_ms / window_ms)
local elapsed_ms = now_ms - (current_win * window_ms)
local reset_ms = math.ceil(window_ms - elapsed_ms)
if reset_ms < 0 then
    reset_ms = 0
end
local weight = 1.0 - (elapsed_ms / window_ms)

local data = redis.call('HMGET', key, 'win', 'curr', 'prev')
local win = current_win
local curr = 0
local prev = 0

if data[1] ~= false then
    win = tonumber(data[1])
    curr = tonumber(data[2]) or 0
    prev = tonumber(data[3]) or 0
    if current_win > win then
        if current_win == win + 1 then
            prev = curr
        else
            prev = 0
        end
        curr = 0
        win = current_win
    end
end

local estimate = prev * weight + curr
local allowed = 0
local remaining = 0
local retry_ms = 0

if estimate + requested <= limit + eps then
    curr = curr + requested
    allowed = 1
    remaining = math.floor(limit - (estimate + requested) + eps)
    if remaining < 0 then
        remaining = 0
    end
else
    remaining = math.floor(limit - estimate + eps)
    if remaining < 0 then
        remaining = 0
    end
    if requested <= limit then
        if curr + requested <= limit and prev > 0 then
            local excess = estimate + requested - limit
            retry_ms = math.ceil((excess / prev) * window_ms - 1e-6)
            if retry_ms > reset_ms then
                retry_ms = reset_ms
            end
        elseif curr > 0 and curr + requested > limit then
            local next_excess = (curr + requested) - limit
            retry_ms = reset_ms + math.ceil((next_excess / curr) * window_ms - 1e-6)
        else
            retry_ms = reset_ms
        end
        if retry_ms < 1 then
            retry_ms = 1
        end
    end
end

redis.call('HSET', key, 'win', tostring(win), 'curr', tostring(curr), 'prev', tostring(prev))
redis.call('PEXPIRE', key, ttl_ms)

return {allowed, remaining, retry_ms, reset_ms}
