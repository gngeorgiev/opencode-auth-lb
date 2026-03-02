import { describe, expect, test } from "vitest"
import { usageUrl } from "../src/quota.js"

describe("quota", () => {
  test("uses backend-api wham endpoint", () => {
    expect(usageUrl("https://chatgpt.com/backend-api/codex")).toBe("https://chatgpt.com/backend-api/wham/usage")
  })

  test("uses codex usage endpoint for non-backend paths", () => {
    expect(usageUrl("https://api.openai.com/v1")).toBe("https://api.openai.com/api/codex/usage")
  })
})
