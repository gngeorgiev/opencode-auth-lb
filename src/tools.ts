import { tool } from "@opencode-ai/plugin/tool"
import { renderStatus } from "./commands.js"
import { loadStore, saveStore } from "./storage.js"
import type { Account, StoreFile } from "./types.js"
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

function accountState(account: Account, now: number) {
  if (!account.enabled || account.disabled_reason) return "disabled"
  if (account.cooldown_until > now) return `cooldown=${Math.ceil((account.cooldown_until - now) / 1000)}s`
  return "ready"
}

export function renderAuthList(store: StoreFile, now = Date.now()): string {
  if (!store.accounts.length) return "no accounts"
  return store.accounts
    .map((account, idx) => {
      const active = idx === store.state.active_index ? "*" : " "
      const pinned = store.state.pinned_account_id === account.id ? " pinned" : ""
      const mode = account.auth_mode ?? "other"
      const email = account.user_email ? ` email=${account.user_email}` : ""
      return `${active} ${account.id} provider=${account.provider_id} mode=${mode}${email} ${accountState(account, now)}${pinned}`
    })
    .join("\n")
}

export function forgetAccountByID(store: StoreFile, id: string): { ok: boolean; message: string } {
  const idx = store.accounts.findIndex((account) => account.id === id)
  if (idx < 0) return { ok: false, message: `account not found: ${id}` }

  store.accounts.splice(idx, 1)
  if (store.state.pinned_account_id === id) {
    store.state.pinned_account_id = null
  }
  const remappedByModel: Record<string, number> = {}
  for (const [modelID, activeIdx] of Object.entries(store.state.active_index_by_model)) {
    if (activeIdx === idx) continue
    remappedByModel[modelID] = activeIdx > idx ? activeIdx - 1 : activeIdx
  }
  store.state.active_index_by_model = remappedByModel

  if (!store.accounts.length) {
    store.state.active_index = 0
    return { ok: true, message: `forgot ${id}` }
  }
  if (store.state.active_index === idx) {
    store.state.active_index = Math.min(idx, store.accounts.length - 1)
  } else if (store.state.active_index > idx) {
    store.state.active_index -= 1
  }
  return { ok: true, message: `forgot ${id}` }
}

export const LBAuthListTool = tool({
  description: "List plugin-owned auth accounts",
  args: {},
  async execute() {
    const store = await loadStore()
    return renderAuthList(store)
  },
})

export const LBForgetTool = tool({
  description: "Forget one stored account by id",
  args: {
    account_id: tool.schema.string(),
  },
  async execute(args) {
    const id = args.account_id.trim()
    if (!id) return "account_id required"
    const store = await loadStore()
    const result = forgetAccountByID(store, id)
    if (!result.ok) return result.message
    await saveStore(store)
    return result.message
  },
})
