export function isRateLimit(res: Response) {
  return res.status === 429
}

export function isRetryable5xx(res: Response) {
  return res.status >= 500 && res.status <= 599
}

export function isAuthFailure(res: Response) {
  return res.status === 401 || res.status === 403
}

export function parseRetryAfter(res: Response): number | null {
  const raw = res.headers.get("retry-after")?.trim()
  if (!raw) return null
  if (/^\d+$/.test(raw)) return Number(raw) * 1000
  const t = Date.parse(raw)
  if (Number.isNaN(t)) return null
  const ms = t - Date.now()
  return ms > 0 ? ms : null
}

export function defaultBackoffMs(res: Response): number {
  if (isRateLimit(res)) return 30_000
  if (isRetryable5xx(res)) return 5_000
  return 1_000
}
