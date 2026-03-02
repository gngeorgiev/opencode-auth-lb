import { describe, expect, test, vi, beforeEach, afterEach } from "vitest"
import { maybeRefreshQuota } from "../src/quota.js"
import { DEFAULT_STORE, type StoreFile } from "../src/types.js"

describe("quota parsing", () => {
  const originalFetch = global.fetch

  beforeEach(() => {
    vi.restoreAllMocks()
  })

  afterEach(() => {
    global.fetch = originalFetch
  })

  test("parses used_percent windows into 0-100 limits", async () => {
    const now = Date.now()
    const store: StoreFile = {
      ...structuredClone(DEFAULT_STORE),
      accounts: [
        {
          id: "openai",
          provider_id: "openai",
          label: "OpenAI",
          enabled: true,
          base_url: "https://chatgpt.com/backend-api",
          api_key: "x",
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
            source: "",
          },
        },
      ],
    }

    global.fetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          rate_limit: {
            primary_window: {
              used_percent: 12,
              reset_after_seconds: 100,
            },
            secondary_window: {
              used_percent: 47,
              reset_at: 1772678595,
            },
          },
        }),
        { status: 200 },
      )
    }) as any

    await maybeRefreshQuota(store, now)

    const q = store.accounts[0]!.quota
    expect(q.daily_limit).toBe(100)
    expect(q.daily_used).toBe(12)
    expect(q.weekly_limit).toBe(100)
    expect(q.weekly_used).toBe(47)
    expect(q.daily_reset_at).toBeGreaterThan(Math.floor(now / 1000))
    expect(q.weekly_reset_at).toBe(1772678595)
  })
})
