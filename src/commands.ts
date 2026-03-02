import type { StoreFile } from "./types.js"
import { score } from "./policy.js"

function bar(percent: number, width = 20) {
  const clamped = Math.max(0, Math.min(100, percent))
  const filled = Math.round((clamped / 100) * width)
  return `${"█".repeat(filled)}${"░".repeat(Math.max(0, width - filled))}`
}

function usageLine(label: string, used: number, limit: number) {
  if (!limit || limit <= 0) return `${label}: n/a`
  const remaining = Math.max(0, limit - used)
  const remainingPct = (remaining / limit) * 100
  return `${label}: ${bar(remainingPct)} ${remainingPct.toFixed(1)}% left`
}

export function renderStatus(store: StoreFile, now = Date.now()): string {
  const rows = store.accounts
    .map((account, idx) => {
      const active = idx === store.state.active_index ? "*" : " "
      const cooling = account.cooldown_until > now ? `cooldown=${Math.ceil((account.cooldown_until - now) / 1000)}s` : "ready"
      return [
        `${active} ${account.id} (${account.provider_id}) score=${score(account, store).toFixed(3)} ${cooling}`,
        `  ${usageLine("daily ", account.quota.daily_used, account.quota.daily_limit)}`,
        `  ${usageLine("weekly", account.quota.weekly_used, account.quota.weekly_limit)}`,
      ].join("\n")
    })
    .join("\n")

  return [
    `mode=${store.policy.mode}`,
    `messages=${store.state.message_counter}`,
    `pinned=${store.state.pinned_account_id ?? "none"}`,
    rows || "no accounts",
  ].join("\n")
}
