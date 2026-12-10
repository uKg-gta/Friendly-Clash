export const MAX_RESULT_UPLOAD_ATTEMPTS = 10;
export const BASE_RETRY_DELAY_MS = 1_000;
export const MAX_RETRY_DELAY_MS = 3_600_000;
export const MIN_RETRY_DELAY_MS = 1_000;
export const MAX_JITTER_MS = 30_000;
export const RESULT_UPLOAD_TIMEOUT_MS = 10_000;

export type ResultFailureKind = 'temporary_network_error' | 'temporary_http_error' | 'permanent_http_error';
export type DeadLetterReason = 'permanent_http_error' | 'retry_exhausted';

export type DeadLetterResultRecord = {
  matchId: string;
  attempts: number;
  lastStatus: number | null;
  failureKind: DeadLetterReason;
  errorSummary: string;
  failedAt: number;
};

export type ResultRetryDecision =
  | {
      action: 'retry';
      failureKind: 'temporary_network_error' | 'temporary_http_error';
      delayMs: number;
      retryAfterMs: number | null;
    }
  | {
      action: 'dead_letter';
      failureKind: DeadLetterReason;
    };

/**
 * Parses an HTTP Retry-After header (either delta-seconds or an HTTP-date)
 * into a bounded millisecond delay, or null when missing/unparseable.
 */
export function parseRetryAfterMs(headerValue: string | null | undefined, nowMs: number): number | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  if (trimmed.length === 0) return null;

  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (!Number.isFinite(seconds)) return null;
    return Math.min(MAX_RETRY_DELAY_MS, Math.max(MIN_RETRY_DELAY_MS, seconds * 1_000));
  }

  const parsedDate = Date.parse(trimmed);
  if (!Number.isFinite(parsedDate)) return null;
  const delta = parsedDate - nowMs;
  return Math.min(MAX_RETRY_DELAY_MS, Math.max(MIN_RETRY_DELAY_MS, delta));
}

/**
 * Classifies an upload failure status code:
 * - 0: network error, timeout, or transport failure (temporary)
 * - 408 / 429 / 5xx: transient server or rate-limit failure (temporary)
 * - Other 4xx (400, 401, 403, 404, 409, 413, 422, ...): permanent failure
 */
export function classifyResultFailure(status: number): ResultFailureKind {
  if (status === 0) return 'temporary_network_error';
  if (status === 408 || status === 429 || status >= 500) return 'temporary_http_error';
  if (status >= 400 && status < 500) return 'permanent_http_error';
  return 'temporary_http_error';
}

/**
 * Computes exponential backoff with bounded jitter, honoring Retry-After when present.
 */
export function computeRetryDelayMs(attempts: number, retryAfterMs: number | null, rng: () => number): number {
  const safeAttempt = Math.max(1, attempts);
  const exponentialBase = Math.min(BASE_RETRY_DELAY_MS * 2 ** (safeAttempt - 1), MAX_RETRY_DELAY_MS);
  const maxJitter = Math.min(Math.floor(exponentialBase * 0.25), MAX_JITTER_MS);
  const clampedRng = Math.min(1, Math.max(0, rng()));
  const jitter = Math.floor(clampedRng * maxJitter);
  const backoffDelay = Math.min(MAX_RETRY_DELAY_MS, Math.max(MIN_RETRY_DELAY_MS, exponentialBase + jitter));
  if (retryAfterMs !== null) {
    return Math.min(MAX_RETRY_DELAY_MS, Math.max(backoffDelay, retryAfterMs));
  }
  return backoffDelay;
}

/**
 * Decides whether a failed match-result upload should be retried or moved to dead-letter storage.
 */
export function decideResultUploadFailure(input: {
  status: number;
  attempts: number;
  retryAfterHeader?: string | null;
  nowMs: number;
  rng: () => number;
  maxAttempts?: number;
}): ResultRetryDecision {
  const maxAttempts = input.maxAttempts ?? MAX_RESULT_UPLOAD_ATTEMPTS;
  const failureKind = classifyResultFailure(input.status);
  if (failureKind === 'permanent_http_error') {
    return { action: 'dead_letter', failureKind: 'permanent_http_error' };
  }
  if (input.attempts >= maxAttempts) {
    return { action: 'dead_letter', failureKind: 'retry_exhausted' };
  }
  const retryAfterMs =
    input.status === 429 || input.status === 503 ? parseRetryAfterMs(input.retryAfterHeader, input.nowMs) : null;
  const delayMs = computeRetryDelayMs(input.attempts, retryAfterMs, input.rng);
  return {
    action: 'retry',
    failureKind,
    delayMs,
    retryAfterMs,
  };
}

/**
 * Produces a short, credential-free diagnostic summary for logs and dead-letter rows.
 */
export function sanitizeErrorSummary(status: number, detail: string | null | undefined): string {
  const cleanDetail = (detail ?? '')
    .replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]')
    .replace(/[0-9a-f]{48,}/gi, '[REDACTED]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
  if (status === 0) return cleanDetail ? `network_error: ${cleanDetail}` : 'network_error';
  return cleanDetail ? `http_${status}: ${cleanDetail}` : `http_${status}`;
}
