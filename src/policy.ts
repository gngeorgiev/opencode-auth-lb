import { healthyIndexes } from "./accounts.js"
import type { Account, Selection, StoreFile } from "./types.js"

function ratio(limit: number, used: number) {
  if (limit <= 0) return 0
  const v = (limit - used) / limit
  return Math.max(0, Math.min(1, v))
}

export function score(account: Account, store: StoreFile) {
  const daily = ratio(account.quota.daily_limit, account.quota.daily_used)
  const weekly = ratio(account.quota.weekly_limit, account.quota.weekly_used)
  const dailyWeight = Math.max(0, store.policy.weights.daily)
  const weeklyWeight = Math.max(0, store.policy.weights.weekly)
  const total = dailyWeight + weeklyWeight
  if (total <= 0) return 0
  return (dailyWeight / total) * daily + (weeklyWeight / total) * weekly
}

function nextHealthy(healthy: number[], current: number) {
  const at = healthy.indexOf(current)
  if (at === -1) return healthy[0]
  return healthy[(at + 1) % healthy.length]
}

export function selectAccount(store: StoreFile, modelID?: string, now = Date.now()): Selection {
  const healthy = healthyIndexes(store, now)
  if (!healthy.length) {
    return { index: -1, score: 0, bestScore: 0, switched: false, switchReason: "none-healthy" }
  }

  if (store.state.pinned_account_id) {
    const idx = healthy.find((i) => store.accounts[i].id === store.state.pinned_account_id)
    if (idx !== undefined) {
      const s = score(store.accounts[idx], store)
      return { index: idx, score: s, bestScore: s, switched: false, switchReason: "pinned" }
    }
  }

  let active = store.state.active_index
  if (modelID && modelID in store.state.active_index_by_model) {
    active = store.state.active_index_by_model[modelID]!
  }

  if (store.policy.mode === "sticky") {
    if (healthy.includes(active)) {
      const s = score(store.accounts[active], store)
      return { index: active, score: s, bestScore: s, switched: false, switchReason: "sticky" }
    }
    const idx = healthy[0]
    const s = score(store.accounts[idx], store)
    return { index: idx, score: s, bestScore: s, switched: true, switchReason: "sticky-fallback" }
  }

  if (store.policy.mode === "round_robin_message") {
    if (!healthy.includes(active)) {
      const idx = healthy[0]
      const s = score(store.accounts[idx], store)
      return { index: idx, score: s, bestScore: s, switched: true, switchReason: "rr-message-fallback" }
    }
    const n = Math.max(1, store.policy.round_robin_messages)
    if (store.state.message_counter > 0 && store.state.message_counter % n === 0) {
      const idx = nextHealthy(healthy, active)
      const s = score(store.accounts[idx], store)
      return { index: idx, score: s, bestScore: s, switched: true, switchReason: "rr-message" }
    }
    const s = score(store.accounts[active], store)
    return { index: active, score: s, bestScore: s, switched: false, switchReason: "rr-message-stay" }
  }

  if (store.policy.mode === "round_robin_time") {
    if (!healthy.includes(active)) {
      const idx = healthy[0]
      const s = score(store.accounts[idx], store)
      return { index: idx, score: s, bestScore: s, switched: true, switchReason: "rr-time-fallback" }
    }
    const rotateMs = Math.max(1, store.policy.round_robin_minutes) * 60_000
    if (store.state.last_rotation_at > 0 && now - store.state.last_rotation_at >= rotateMs) {
      const idx = nextHealthy(healthy, active)
      const s = score(store.accounts[idx], store)
      return { index: idx, score: s, bestScore: s, switched: true, switchReason: "rr-time" }
    }
    const s = score(store.accounts[active], store)
    return { index: active, score: s, bestScore: s, switched: false, switchReason: "rr-time-stay" }
  }

  let bestIndex = healthy[0]
  let bestScore = score(store.accounts[bestIndex], store)
  for (const idx of healthy.slice(1)) {
    const s = score(store.accounts[idx], store)
    if (s > bestScore) {
      bestScore = s
      bestIndex = idx
    }
  }

  if (!healthy.includes(active)) {
    return { index: bestIndex, score: bestScore, bestScore, switched: true, switchReason: "usage-fallback" }
  }

  const curScore = score(store.accounts[active], store)
  // Flat hysteresis gap: delta_percent=10 means switch only when best-current > 0.10.
  const delta = Math.max(0, store.policy.delta_percent) / 100
  if (curScore < bestScore - delta) {
    return { index: bestIndex, score: curScore, bestScore, switched: true, switchReason: "usage-hysteresis" }
  }

  return { index: active, score: curScore, bestScore, switched: false, switchReason: "usage-stay" }
}
