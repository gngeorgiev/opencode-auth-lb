import { describe, expect, test } from "vitest"
import { mergeLBCommands } from "../src/config.js"

describe("config", () => {
  test("adds lb commands when missing", () => {
    const { changed, next } = mergeLBCommands({})
    expect(changed).toBe(true)
    expect(next.command?.["lb-status"]).toBeTruthy()
    expect(next.command?.["lb-policy"]).toBeTruthy()
    expect(next.command?.["lb-pin"]).toBeTruthy()
    expect(next.command?.["lb-forget"]).toBeTruthy()
    expect(next.command?.["lb-auth-list"]).toBeTruthy()
    expect(next.command?.["lb-unpin"]).toBeTruthy()
  })

  test("refreshes existing lb command template", () => {
    const { changed, next } = mergeLBCommands({
      command: {
        "lb-status": {
          template: "custom",
          description: "custom",
        },
      },
    })
    expect(changed).toBe(true)
    expect(next.command?.["lb-status"]?.template).toBe("/lb-status")
  })
})
