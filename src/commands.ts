import type { StoreFile } from "./types.js"
import { score } from "./policy.js"

function bar(percent: number, width = 20) {
  const clamped = Math.max(0, Math.min(100, percent))
  const filled = Math.round((clamped / 100) * width)
  return `${"█".repeat(filled)}${"░".repeat(Math.max(0, width - filled))}`
}

function formatReset(resetAtSec: number, nowMs: number) {
  if (!resetAtSec || resetAtSec <= 0) return "reset n/a"
  const deltaMs = Math.max(0, resetAtSec * 1000 - nowMs)
  const totalMinutes = Math.ceil(deltaMs / 60_000)
  const days = Math.floor(totalMinutes / (60 * 24))
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60)
  const minutes = totalMinutes % 60
  if (days > 0) return `resets in ${days}d ${hours}h`
  if (hours > 0) return `resets in ${hours}h ${minutes}m`
  return `resets in ${minutes}m`
}

function usageLine(label: string, used: number, limit: number, resetAtSec: number, nowMs: number) {
  if (!limit || limit <= 0) return `${label}: n/a`
  const remaining = Math.max(0, limit - used)
  const remainingPct = (remaining / limit) * 100
  return `${label}: ${bar(remainingPct)} ${remainingPct.toFixed(1)}% left (${formatReset(resetAtSec, nowMs)})`
}

export function renderStatus(store: StoreFile, now = Date.now()): string {
  const settings: string[] = [`mode=${store.policy.mode}`, `pinned=${store.state.pinned_account_id ?? "none"}`]

  if (store.policy.mode === "usage_balanced") {
    settings.push(`delta_percent=${store.policy.delta_percent}`)
    settings.push(`weights=daily:${store.policy.weights.daily},weekly:${store.policy.weights.weekly}`)
    settings.push(`quota_refresh_minutes=${store.quota.refresh_interval_minutes}`)
    settings.push(`quota_refresh_messages=${store.quota.refresh_interval_messages}`)
  } else if (store.policy.mode === "round_robin_message") {
    settings.push(`round_robin_messages=${store.policy.round_robin_messages}`)
    settings.push(`messages=${store.state.message_counter}`)
  } else if (store.policy.mode === "round_robin_time") {
    settings.push(`round_robin_minutes=${store.policy.round_robin_minutes}`)
  }

  const rows = store.accounts
    .map((account, idx) => {
      const active = idx === store.state.active_index ? "*" : " "
      const cooling = account.cooldown_until > now ? `cooldown=${Math.ceil((account.cooldown_until - now) / 1000)}s` : "ready"
      const identity = account.user_email ? `${account.id} <${account.user_email}>` : account.id
      return [
        `${active} ${identity} (${account.provider_id}) score=${score(account, store).toFixed(3)} ${cooling}`,
        `  ${usageLine("daily ", account.quota.daily_used, account.quota.daily_limit, account.quota.daily_reset_at, now)}`,
        `  ${usageLine("weekly", account.quota.weekly_used, account.quota.weekly_limit, account.quota.weekly_reset_at, now)}`,
      ].join("\n")
    })
    .join("\n")

  return [...settings, rows || "no accounts"].join("\n")
}
