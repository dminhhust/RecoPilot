function boundedInteger(value, fallback, min, max, name) {
  const parsed = value === undefined || value === '' ? fallback : Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`${name} must be an integer from ${min} to ${max}`);
  }
  return parsed;
}

export function postgresPoolMax(value = process.env.PG_POOL_MAX) {
  return boundedInteger(value, 5, 1, 100, 'PG_POOL_MAX');
}

export function httpListenBacklog(value = process.env.HTTP_LISTEN_BACKLOG) {
  return boundedInteger(value, 8192, 1, 65535, 'HTTP_LISTEN_BACKLOG');
}

export function recommendationMaxInFlight(value = process.env.RECOMMENDATION_MAX_IN_FLIGHT, poolMax = postgresPoolMax()) {
  return boundedInteger(value, Math.min(50, poolMax), 1, 10000, 'RECOMMENDATION_MAX_IN_FLIGHT');
}

export function recommendationMaxWaiting(value = process.env.RECOMMENDATION_MAX_WAITING) {
  return boundedInteger(value, 5000, 0, 50000, 'RECOMMENDATION_MAX_WAITING');
}

export function recommendationQueueTimeoutMs(value = process.env.RECOMMENDATION_QUEUE_TIMEOUT_MS) {
  return boundedInteger(value, 30000, 0, 120000, 'RECOMMENDATION_QUEUE_TIMEOUT_MS');
}
