export interface RetryOptions {
  readonly maxAttempts?: number;
  readonly baseDelayMs?: number;
  readonly maxDelayMs?: number;
  readonly timeoutMs?: number;
  readonly jitterRatio?: number;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly random?: () => number;
}

export class ExternalServiceError extends Error {
  readonly status?: number;
  readonly retryable: boolean;
  readonly attempts: number;

  constructor(
    message: string,
    options: { readonly status?: number; readonly retryable: boolean; readonly attempts: number },
  ) {
    super(message);
    this.name = "ExternalServiceError";
    this.status = options.status;
    this.retryable = options.retryable;
    this.attempts = options.attempts;
  }
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

function parseRetryAfterMs(retryAfterHeader: string | null): number | null {
  if (!retryAfterHeader) return null;
  const seconds = Number(retryAfterHeader);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.round(seconds * 1000);
  }
  const dateMs = Date.parse(retryAfterHeader);
  if (Number.isFinite(dateMs)) {
    return Math.max(0, dateMs - Date.now());
  }
  return null;
}

export function computeBackoffDelayMs(
  attempt: number,
  baseDelayMs: number,
  maxDelayMs: number,
  jitterRatio: number,
  random: () => number,
  retryAfterMs?: number | null,
): number {
  const exp = Math.min(maxDelayMs, baseDelayMs * 2 ** Math.max(0, attempt - 1));
  const jitter = exp * jitterRatio * random();
  const computed = Math.round(exp + jitter);
  if (retryAfterMs !== null && retryAfterMs !== undefined) {
    return Math.min(maxDelayMs, Math.max(computed, retryAfterMs));
  }
  return Math.min(maxDelayMs, computed);
}

export function isRetryableHttpStatus(status: number): boolean {
  return status === 429 || status === 408 || (status >= 500 && status <= 599);
}

/**
 * Executes an HTTP request with bounded retries, exponential backoff + jitter,
 * Retry-After compliance, and per-attempt timeouts.
 */
export async function fetchWithRetry(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  options: RetryOptions = {},
): Promise<Response> {
  const maxAttempts = options.maxAttempts ?? 3;
  const baseDelayMs = options.baseDelayMs ?? 250;
  const maxDelayMs = options.maxDelayMs ?? 5_000;
  const timeoutMs = options.timeoutMs ?? 10_000;
  const jitterRatio = options.jitterRatio ?? 0.25;
  const sleep = options.sleep ?? defaultSleep;
  const random = options.random ?? Math.random;

  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error("Request timeout")), timeoutMs);

    try {
      const response = await fetchImpl(url, {
        ...init,
        signal: init.signal
          ? AbortSignal.any([init.signal, controller.signal])
          : controller.signal,
      });

      if (response.ok) {
        return response;
      }

      const retryable = isRetryableHttpStatus(response.status);
      const bodyText = await response.text().catch(() => "");
      if (!retryable || attempt >= maxAttempts) {
        throw new ExternalServiceError(
          `HTTP ${response.status} from ${url}: ${bodyText.slice(0, 300)}`,
          { status: response.status, retryable, attempts: attempt },
        );
      }

      const retryAfterMs = parseRetryAfterMs(response.headers.get("retry-after"));
      const delayMs = computeBackoffDelayMs(
        attempt,
        baseDelayMs,
        maxDelayMs,
        jitterRatio,
        random,
        retryAfterMs,
      );
      await sleep(delayMs);
    } catch (err) {
      if (err instanceof ExternalServiceError && !err.retryable) {
        throw err;
      }
      lastError = err;
      if (attempt >= maxAttempts) {
        if (err instanceof ExternalServiceError) {
          throw err;
        }
        const message = err instanceof Error ? err.message : String(err);
        throw new ExternalServiceError(`Request failed after ${attempt} attempts: ${message}`, {
          retryable: true,
          attempts: attempt,
        });
      }
      const delayMs = computeBackoffDelayMs(
        attempt,
        baseDelayMs,
        maxDelayMs,
        jitterRatio,
        random,
      );
      await sleep(delayMs);
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError instanceof Error ? lastError : new Error("Unexpected retry termination");
}
