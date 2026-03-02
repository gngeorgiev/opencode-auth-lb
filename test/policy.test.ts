import { describe, expect, test } from "vitest"
import { score, selectAccount } from "../src/policy.js"
import type { StoreFile } from "../src/types.js"
import { DEFAULT_STORE } from "../src/types.js"

function baseStore(): StoreFile {
  return {
    ...structuredClone(DEFAULT_STORE),
    accounts: [
      {
        id: "a",
        provider_id: "openai",
        label: "a",
        enabled: true,
        base_url: "https://api.openai.com/v1",
        api_key: "k1",
        cooldown_until: 0,
        last_used_at: 0,
        last_switch_reason: "",
        quota: {
          daily_limit: 100,
          daily_used: 0,
          daily_reset_at: 0,
          weekly_limit: 100,
          weekly_used: 0,
          weekly_reset_at: 0,
          last_sync_at: 0,
          source: "",
        },
      },
      {
        id: "b",
        provider_id: "openai",
        label: "b",
        enabled: true,
        base_url: "https://api.openai.com/v1",
        api_key: "k2",
        cooldown_until: 0,
        last_used_at: 0,
        last_switch_reason: "",
        quota: {
          daily_limit: 100,
          daily_used: 0,
          daily_reset_at: 0,
          weekly_limit: 100,
          weekly_used: 0,
          weekly_reset_at: 0,
          last_sync_at: 0,
          source: "",
        },
      },
    ],
  }
}

describe("policy", () => {
  test("usage_balanced switches when current is lower than hysteresis threshold", () => {
    const store = baseStore()
    store.policy.mode = "usage_balanced"
    store.policy.delta_percent = 10
    store.state.active_index = 0
    store.accounts[0]!.quota.daily_used = 70
    store.accounts[0]!.quota.weekly_used = 70
    store.accounts[1]!.quota.daily_used = 20
    store.accounts[1]!.quota.weekly_used = 20

    const sel = selectAccount(store)
    expect(sel.index).toBe(1)
    expect(sel.switched).toBe(true)
  })

  test("usage_balanced uses flat hysteresis gap, not relative-to-best", () => {
    const store = baseStore()
    store.policy.mode = "usage_balanced"
    store.policy.delta_percent = 10 // flat gap of 0.10
    store.state.active_index = 0

    // current score 0.71
    store.accounts[0]!.quota.daily_used = 29
    store.accounts[0]!.quota.weekly_used = 29
    // best score 0.80
    store.accounts[1]!.quota.daily_used = 20
    store.accounts[1]!.quota.weekly_used = 20

    const sel = selectAccount(store)
    expect(sel.index).toBe(0)
    expect(sel.switched).toBe(false)
  })

  test("round_robin_message rotates on threshold", () => {
    const store = baseStore()
    store.policy.mode = "round_robin_message"
    store.policy.round_robin_messages = 3
    store.state.active_index = 0
    store.state.message_counter = 3

    const sel = selectAccount(store)
    expect(sel.index).toBe(1)
    expect(sel.switched).toBe(true)
  })

  test("sticky keeps active account", () => {
    const store = baseStore()
    store.policy.mode = "sticky"
    store.state.active_index = 1

    const sel = selectAccount(store)
    expect(sel.index).toBe(1)
    expect(sel.switched).toBe(false)
  })

  test("normalizes percentage-style weights", () => {
    const store = baseStore()
    store.accounts[0]!.quota.daily_used = 10
    store.accounts[0]!.quota.weekly_used = 20

    store.policy.weights = { daily: 60, weekly: 40 }
    const percentScore = score(store.accounts[0]!, store)

    store.policy.weights = { daily: 0.6, weekly: 0.4 }
    const decimalScore = score(store.accounts[0]!, store)

    expect(percentScore).toBeCloseTo(decimalScore, 10)
  })
})
