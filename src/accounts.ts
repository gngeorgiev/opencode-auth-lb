import type { StoreFile } from "./types.js"

export function refreshExpiredCooldowns(store: StoreFile, now = Date.now()) {
  for (const account of store.accounts) {
    if (account.cooldown_until > 0 && account.cooldown_until <= now) {
      account.cooldown_until = 0
    }
  }
}

export function healthyIndexes(store: StoreFile, now = Date.now()): number[] {
  const out: number[] = []
  for (const [index, account] of store.accounts.entries()) {
    if (!account.enabled) continue
    if (account.disabled_reason) continue
    if (account.cooldown_until > now) continue
    out.push(index)
  }
  return out
}

export function minCooldownMs(store: StoreFile, now = Date.now()) {
  let best = Number.POSITIVE_INFINITY
  for (const account of store.accounts) {
    if (account.cooldown_until <= now) continue
    best = Math.min(best, account.cooldown_until - now)
  }
  return Number.isFinite(best) ? best : 1_000
}
