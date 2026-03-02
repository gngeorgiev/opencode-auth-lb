import { describe, expect, test } from "vitest"
import { maxAttempts, readMode } from "../src/debug.js"

describe("debug", () => {
  test("defaults mode to full", () => {
    delete process.env.OPENCODE_LB_MODE
    expect(readMode()).toBe("full")
  })

  test("parses known mode", () => {
    process.env.OPENCODE_LB_MODE = "lb_no_quota"
    expect(readMode()).toBe("lb_no_quota")
  })

  test("max attempts fallback", () => {
    delete process.env.OPENCODE_LB_MAX_ATTEMPTS
    expect(maxAttempts()).toBe(3)
    process.env.OPENCODE_LB_MAX_ATTEMPTS = "7"
    expect(maxAttempts()).toBe(7)
  })
})
