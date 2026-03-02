import type { Account, StoreFile } from "./types.js"

export function usageUrl(baseURL: string): string {
  const base = new URL(baseURL)
  if (base.pathname.includes("/backend-api")) {
    base.pathname = "/backend-api/wham/usage"
  } else {
    base.pathname = "/api/codex/usage"
  }
  return base.toString()
}

export function hasFreshQuota(store: StoreFile, now = Date.now()) {
  const ttlMs = Math.max(1, store.quota.cache_ttl_minutes) * 60_000
  return store.accounts.some((account) => {
    if (!account.enabled || account.disabled_reason) return false
    if (!account.quota.last_sync_at) return false
    return now - account.quota.last_sync_at <= ttlMs
  })
}

export async function maybeRefreshQuota(store: StoreFile, now = Date.now()) {
  const refreshMs = Math.max(1, store.quota.refresh_interval_minutes) * 60_000
  await Promise.all(
    store.accounts.map(async (account) => {
      if (!account.enabled || account.disabled_reason) return
      if (!account.base_url.includes("chatgpt.com") && !account.base_url.includes("backend-api")) return
      if (!account.api_key) return
      if (account.quota.last_sync_at > 0 && now - account.quota.last_sync_at < refreshMs) return

      const ctrl = new AbortController()
      const timeout = setTimeout(() => ctrl.abort(), 15_000)
      try {
        const res = await fetch(usageUrl(account.base_url), {
          method: "GET",
          headers: {
            authorization: `Bearer ${account.api_key}`,
          },
          signal: ctrl.signal,
        })
        if (!res.ok) return
        const json = (await res.json()) as any
        const primary = json?.rate_limit?.primary_window
        const secondary = json?.rate_limit?.secondary_window
        account.quota.daily_limit = Number(primary?.limit ?? 0)
        account.quota.daily_used = Number(primary?.used ?? 0)
        account.quota.daily_reset_at = Number(primary?.resets_at ?? 0)
        account.quota.weekly_limit = Number(secondary?.limit ?? 0)
        account.quota.weekly_used = Number(secondary?.used ?? 0)
        account.quota.weekly_reset_at = Number(secondary?.resets_at ?? 0)
        account.quota.last_sync_at = now
        account.quota.source = "openai_usage_api"
      } catch {
        // fail-open
      } finally {
        clearTimeout(timeout)
      }
    }),
  )
}

export function resetStaleQuotaFallback(store: StoreFile, now = Date.now()) {
  if (store.policy.mode !== "usage_balanced") return
  if (hasFreshQuota(store, now)) return
  store.policy.mode = "sticky"
}

export function mergeQuotaState(current: Account | undefined, next: Account): Account {
  if (!current) return next
  return {
    ...next,
    cooldown_until: current.cooldown_until,
    last_used_at: current.last_used_at,
    last_switch_reason: current.last_switch_reason,
    disabled_reason: current.disabled_reason,
    quota: {
      ...next.quota,
      ...current.quota,
    },
  }
}
