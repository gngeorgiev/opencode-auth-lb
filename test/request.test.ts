import { describe, expect, test } from "vitest"
import { isOpenAIRequest, rewriteForAccount } from "../src/request.js"

describe("request", () => {
  test("detects openai url", () => {
    expect(isOpenAIRequest("https://api.openai.com/v1/responses")).toBe(true)
    expect(isOpenAIRequest("https://example.com/foo")).toBe(false)
  })

  test("rewrites host and auth header", () => {
    const [url, init] = rewriteForAccount(
      "https://api.openai.com/v1/responses",
      { headers: { authorization: "Bearer old" } },
      {
        id: "a",
        provider_id: "openai",
        label: "A",
        enabled: true,
        base_url: "https://alt.example.com/v1",
        api_key: "new-key",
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
    )

    expect(url.host).toBe("alt.example.com")
    expect(url.pathname).toBe("/v1/responses")
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer new-key")
  })

  test("maps backend-api responses to codex responses endpoint", () => {
    const [url] = rewriteForAccount(
      "https://api.openai.com/v1/responses",
      {},
      {
        id: "codex",
        provider_id: "openai",
        label: "Codex",
        enabled: true,
        base_url: "https://chatgpt.com/backend-api",
        api_key: "k",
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
    )

    expect(url.host).toBe("chatgpt.com")
    expect(url.pathname).toBe("/backend-api/codex/responses")
  })
})
