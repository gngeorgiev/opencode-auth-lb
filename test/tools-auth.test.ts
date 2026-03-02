import { describe, expect, test } from "vitest"
import { DEFAULT_STORE, type Account, type StoreFile } from "../src/types.js"
import { forgetAccountByID, renderAuthList } from "../src/tools.js"

function mkAccount(id: string, idx: number): Account {
  return {
    id,
    provider_id: "openai",
    label: "OpenAI",
    auth_mode: "oauth",
    auth_fingerprint: `fp-${id}`,
    enabled: true,
    base_url: "https://chatgpt.com/backend-api",
    api_key: `k-${idx}`,
    user_email: `${id}@example.com`,
    cooldown_until: 0,
    last_used_at: 0,
    last_switch_reason: "",
    quota: {
      daily_limit: 0,
      daily_used: 0,
      daily_reset_at: 0,
      weekly_limit: 0,
      weekly_used: 0,
      weekly_reset_at: 0,
      last_sync_at: 0,
      last_sync_message_counter: 0,
      source: "",
    },
  }
}

describe("auth tools", () => {
  test("renderAuthList includes active and pinned markers", () => {
    const store: StoreFile = {
      ...structuredClone(DEFAULT_STORE),
      state: {
        ...structuredClone(DEFAULT_STORE.state),
        active_index: 1,
        pinned_account_id: "openai:b",
      },
      accounts: [mkAccount("openai:a", 0), mkAccount("openai:b", 1)],
    }

    const text = renderAuthList(store, Date.now())
    expect(text).toContain("* openai:b")
    expect(text).toContain("pinned")
    expect(text).toContain("mode=oauth")
  })

  test("forgetAccountByID removes account and remaps active indexes", () => {
    const store: StoreFile = {
      ...structuredClone(DEFAULT_STORE),
      state: {
        ...structuredClone(DEFAULT_STORE.state),
        active_index: 2,
        pinned_account_id: "openai:b",
        active_index_by_model: {
          "openai/gpt-4.1": 2,
          "openai/gpt-4o": 1,
          "openai/o3": 0,
        },
      },
      accounts: [mkAccount("openai:a", 0), mkAccount("openai:b", 1), mkAccount("openai:c", 2)],
    }

    const result = forgetAccountByID(store, "openai:b")
    expect(result.ok).toBe(true)
    expect(store.accounts.map((a) => a.id)).toEqual(["openai:a", "openai:c"])
    expect(store.state.pinned_account_id).toBe(null)
    expect(store.state.active_index).toBe(1)
    expect(store.state.active_index_by_model).toEqual({
      "openai/gpt-4.1": 1,
      "openai/o3": 0,
    })
  })
})
