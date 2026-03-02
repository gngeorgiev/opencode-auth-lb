import type { Account, StoreFile } from "./types.js"
import { trace } from "./debug.js"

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
  const refreshMessages = Math.max(1, store.quota.refresh_interval_messages)
  await Promise.all(
    store.accounts.map(async (account) => {
      if (!account.enabled || account.disabled_reason) {
        await trace("quota.skip", { accountID: account.id, reason: "disabled" })
        return
      }
      if (!account.base_url.includes("chatgpt.com") && !account.base_url.includes("backend-api")) {
        await trace("quota.skip", { accountID: account.id, reason: "unsupported_base_url", baseURL: account.base_url })
        return
      }
      if (!account.api_key) {
        await trace("quota.skip", { accountID: account.id, reason: "missing_api_key" })
        return
      }
      const hasNoParsedQuota = account.quota.daily_limit <= 0 || account.quota.weekly_limit <= 0
      const lastSyncMessageCounter = Math.max(0, Number(account.quota.last_sync_message_counter ?? 0))
      const messagesSinceSync = Math.max(0, store.state.message_counter - lastSyncMessageCounter)
      const dueByMessages = messagesSinceSync >= refreshMessages
      const dueByTime = account.quota.last_sync_at <= 0 || now - account.quota.last_sync_at >= refreshMs
      if (!hasNoParsedQuota && !dueByTime && !dueByMessages) {
        await trace("quota.skip", {
          accountID: account.id,
          reason: "refresh_interval_or_messages",
          lastSyncAt: account.quota.last_sync_at,
          lastSyncMessageCounter,
          messagesSinceSync,
          refreshMessages,
          refreshMs,
        })
        return
      }

      const ctrl = new AbortController()
      const timeout = setTimeout(() => ctrl.abort(), 15_000)
      try {
        const url = usageUrl(account.base_url)
        await trace("quota.fetch", { accountID: account.id, url })
        const res = await fetch(url, {
          method: "GET",
          headers: {
            authorization: `Bearer ${account.api_key}`,
          },
          signal: ctrl.signal,
        })
        await trace("quota.fetch.response", { accountID: account.id, status: res.status })
        if (!res.ok) {
          return
        }
        const json = (await res.json()) as any
        const primary = json?.rate_limit?.primary_window
        const secondary = json?.rate_limit?.secondary_window
        const p = parseWindow(primary, now)
        const s = parseWindow(secondary, now)
        account.quota.daily_limit = p.limit
        account.quota.daily_used = p.used
        account.quota.daily_reset_at = p.resetAt
        account.quota.weekly_limit = s.limit
        account.quota.weekly_used = s.used
        account.quota.weekly_reset_at = s.resetAt
        account.quota.last_sync_at = now
        account.quota.last_sync_message_counter = store.state.message_counter
        account.quota.source = "openai_usage_api"
        await trace("quota.parsed", {
          accountID: account.id,
          primaryRaw: {
            limit: primary?.limit,
            used: primary?.used,
            used_percent: primary?.used_percent,
            reset_after_seconds: primary?.reset_after_seconds,
            reset_at: primary?.reset_at,
            resets_at: primary?.resets_at,
          },
          secondaryRaw: {
            limit: secondary?.limit,
            used: secondary?.used,
            used_percent: secondary?.used_percent,
            reset_after_seconds: secondary?.reset_after_seconds,
            reset_at: secondary?.reset_at,
            resets_at: secondary?.resets_at,
          },
          mapped: {
            daily_limit: p.limit,
            daily_used: p.used,
            daily_reset_at: p.resetAt,
            weekly_limit: s.limit,
            weekly_used: s.used,
            weekly_reset_at: s.resetAt,
            last_sync_message_counter: account.quota.last_sync_message_counter,
          },
        })
      } catch {
        await trace("quota.fetch.error", { accountID: account.id })
      } finally {
        clearTimeout(timeout)
      }
    }),
  )
}

function parseWindow(window: any, nowMs: number): { limit: number; used: number; resetAt: number } {
  const limit = Number(window?.limit ?? 0)
  const used = Number(window?.used ?? 0)
  const resetAtDirect = Number(window?.resets_at ?? window?.reset_at ?? 0)
  const resetAfterSec = Number(window?.reset_after_seconds ?? 0)
  const resetAt = resetAtDirect > 0 ? resetAtDirect : resetAfterSec > 0 ? Math.floor(nowMs / 1000) + resetAfterSec : 0

  if (limit > 0) {
    return {
      limit,
      used: Math.max(0, used),
      resetAt,
    }
  }

  // New OpenAI usage shape reports only used_percent.
  const usedPercent = Number(window?.used_percent ?? 0)
  if (usedPercent >= 0) {
    return {
      limit: 100,
      used: Math.max(0, Math.min(100, usedPercent)),
      resetAt,
    }
  }

  return { limit: 0, used: 0, resetAt }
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
