import { describe, expect, test } from "vitest"
import { renderStatus } from "../src/commands.js"
import { DEFAULT_STORE, type StoreFile } from "../src/types.js"

describe("commands", () => {
  test("status includes daily and weekly usage", () => {
    const store: StoreFile = {
      ...structuredClone(DEFAULT_STORE),
      accounts: [
        {
          id: "openai",
          provider_id: "openai",
          label: "OpenAI",
          enabled: true,
          base_url: "https://api.openai.com/v1",
          api_key: "k",
          user_email: "alice@example.com",
          cooldown_until: 0,
          last_used_at: 0,
          last_switch_reason: "",
          quota: {
            daily_limit: 100,
            daily_used: 35,
            daily_reset_at: 2_000_000_000,
            weekly_limit: 500,
            weekly_used: 120,
            weekly_reset_at: 2_000_000_000,
            last_sync_at: 0,
            source: "",
          },
        },
      ],
    }

    const text = renderStatus(store, 1_999_900_000_000)
    expect(text).toContain("daily :")
    expect(text).toContain("weekly:")
    expect(text).toContain("% left")
    expect(text).toContain("resets in")
    expect(text).toContain("<alice@example.com>")
    expect(text).toContain("delta_percent=10")
    expect(text).toContain("weights=daily:60,weekly:40")
    expect(text).not.toContain("\nmessages=")
  })
})
