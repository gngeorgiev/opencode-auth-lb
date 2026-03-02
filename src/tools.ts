import { tool } from "@opencode-ai/plugin/tool"
import { renderStatus } from "./commands.js"
import { loadStore, saveStore } from "./storage.js"
import type { StoreFile } from "./types.js"
import { debugLogPath, maxAttempts, readMode, telemetryEnabled } from "./debug.js"
import { maybeRefreshQuota, resetStaleQuotaFallback } from "./quota.js"

export const LBStatusTool = tool({
  description: "Show OpenAI LB status including active account and usage",
  args: {},
  async execute() {
    const store = await loadStore()
    const now = Date.now()
    await maybeRefreshQuota(store, now)
    resetStaleQuotaFallback(store, now)
    await saveStore(store)
    return renderStatus(store)
  },
})

export const LBPolicyTool = tool({
  description: "Set load-balancer policy mode",
  args: {
    mode: tool.schema.enum(["sticky", "round_robin_message", "round_robin_time", "usage_balanced"]),
  },
  async execute(args) {
    const store = await loadStore()
    store.policy.mode = args.mode as StoreFile["policy"]["mode"]
    await saveStore(store)
    return `policy set to ${args.mode}`
  },
})

export const LBPinTool = tool({
  description: "Pin load balancer to a specific account id",
  args: {
    account_id: tool.schema.string(),
  },
  async execute(args) {
    const id = args.account_id.trim()
    if (!id) return "account_id required"
    const store = await loadStore()
    store.state.pinned_account_id = id
    await saveStore(store)
    return `pinned ${id}`
  },
})

export const LBUnpinTool = tool({
  description: "Remove load balancer pin",
  args: {},
  async execute() {
    const store = await loadStore()
    store.state.pinned_account_id = null
    await saveStore(store)
    return "unpinned"
  },
})

export const LBDebugTool = tool({
  description: "Show LB debug mode and trace config",
  args: {},
  async execute() {
    const mode = readMode()
    return `mode=${mode} trace=${debugLogPath()} max_attempts=${maxAttempts()} telemetry=${telemetryEnabled(mode)}`
  },
})
