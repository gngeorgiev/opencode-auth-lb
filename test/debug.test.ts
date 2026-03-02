import { describe, expect, test } from "vitest"
import { maxAttempts, telemetryEnabled } from "../src/debug.js"

describe("debug", () => {
  test("telemetry enabled by default", () => {
    delete process.env.OPENCODE_LB_TELEMETRY
    expect(telemetryEnabled()).toBe(true)
    process.env.OPENCODE_LB_TELEMETRY = "0"
    expect(telemetryEnabled()).toBe(false)
  })

  test("max attempts fallback", () => {
    delete process.env.OPENCODE_LB_MAX_ATTEMPTS
    expect(maxAttempts()).toBe(3)
    process.env.OPENCODE_LB_MAX_ATTEMPTS = "7"
    expect(maxAttempts()).toBe(7)
  })
})
