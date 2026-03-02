import { describe, expect, test } from "vitest"
import { defaultBackoffMs, isAuthFailure, isRateLimit, isRetryable5xx, parseRetryAfter } from "../src/backoff.js"

describe("backoff", () => {
  test("classifies statuses", () => {
    expect(isRateLimit(new Response(null, { status: 429 }))).toBe(true)
    expect(isRetryable5xx(new Response(null, { status: 503 }))).toBe(true)
    expect(isAuthFailure(new Response(null, { status: 401 }))).toBe(true)
    expect(isAuthFailure(new Response(null, { status: 403 }))).toBe(true)
  })

  test("parses retry-after seconds", () => {
    const res = new Response(null, { status: 429, headers: { "retry-after": "7" } })
    expect(parseRetryAfter(res)).toBe(7000)
  })

  test("uses default backoff", () => {
    expect(defaultBackoffMs(new Response(null, { status: 429 }))).toBe(30000)
    expect(defaultBackoffMs(new Response(null, { status: 500 }))).toBe(5000)
  })
})
