// In-memory sliding-window limits. Adequate for a single container; state resets on restart.
export function createRateLimiter({ perIp, windowMs, globalPerHour }, now = () => Date.now()) {
  const hits = new Map();
  let global = [];

  return function allow(key) {
    const time = now();
    global = global.filter(at => time - at < 3_600_000);
    const recent = (hits.get(key) ?? []).filter(at => time - at < windowMs);
    if (recent.length >= perIp || global.length >= globalPerHour) {
      hits.set(key, recent);
      return false;
    }
    recent.push(time);
    hits.set(key, recent);
    global.push(time);
    // Drop idle entries so the map cannot grow without bound.
    if (hits.size > 10_000) for (const [ip, times] of hits) if (!times.some(at => time - at < windowMs)) hits.delete(ip);
    return true;
  };
}
