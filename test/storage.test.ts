import { mkdtemp, readFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { describe, expect, test } from "vitest"
import { loadStore, saveStore } from "../src/storage.js"

describe("storage", () => {
  test("persists plugin-owned account credentials", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "opencode-lb-storage-"))
    const file = path.join(dir, "store.json")

    const store = await loadStore(file)
    store.accounts.push({
      id: "openai:alice",
      provider_id: "openai",
      label: "OpenAI",
      auth_mode: "oauth",
      auth_fingerprint: "openai|oauth|alice@example.com|abc123",
      enabled: true,
      base_url: "https://chatgpt.com/backend-api",
      api_key: "secret-token",
      chatgpt_account_id: "acct_1",
      user_email: "alice@example.com",
      cooldown_until: 0,
      last_used_at: 0,
      last_switch_reason: "test",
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
    })

    await saveStore(store, file)
    const raw = JSON.parse(await readFile(file, "utf8")) as { accounts: Array<{ api_key: string }> }
    expect(raw.accounts[0]?.api_key).toBe("secret-token")

    const loaded = await loadStore(file)
    expect(loaded.accounts[0]?.api_key).toBe("secret-token")
    expect(loaded.accounts[0]?.auth_mode).toBe("oauth")
  })
})
