import type { Plugin, PluginInput } from "@opencode-ai/plugin"
import { createHash } from "node:crypto"
import { defaultBackoffMs, isAuthFailure, isRateLimit, isRetryable5xx, parseRetryAfter } from "./backoff.js"
import { minCooldownMs, refreshExpiredCooldowns } from "./accounts.js"
import { loadStore, saveStore } from "./storage.js"
import { selectAccount } from "./policy.js"
import { isOpenAIRequest, rewriteForAccount, toURL } from "./request.js"
import { maybeRefreshQuota, resetStaleQuotaFallback } from "./quota.js"
import { logEvent, toast } from "./telemetry.js"
import type { Account, StoreFile } from "./types.js"
import { LB_COMMANDS } from "./config.js"
import { maxAttempts, readMode, telemetryEnabled, trace, withTimeout } from "./debug.js"
import { LBAuthListTool, LBForgetTool, LBPinTool, LBPolicyTool, LBStatusTool, LBUnpinTool } from "./tools.js"
import { handled } from "./command-handled.js"
import { refreshProviderAuth, registerAuthResolver, type RuntimeAuthState } from "./runtime-auth.js"

let initialPickToastShown = false

function authToKey(auth: unknown): string | undefined {
  if (!auth || typeof auth !== "object") return undefined
  const input = auth as Record<string, unknown>
  if (input.type === "api" && typeof input.key === "string") return input.key
  if (input.type === "oauth" && typeof input.access === "string") return input.access
  if (input.type === "wellknown") {
    if (typeof input.key === "string") return input.key
    if (typeof input.token === "string") return input.token
  }
  return undefined
}

function authType(auth: unknown): string | undefined {
  if (!auth || typeof auth !== "object") return undefined
  const v = (auth as Record<string, unknown>).type
  return typeof v === "string" ? v : undefined
}

function decodeJwtPayload(token: string): Record<string, unknown> | undefined {
  const parts = token.split(".")
  if (parts.length < 2) return undefined
  const payload = parts[1]
  if (!payload) return undefined
  try {
    const base64 = payload.replace(/-/g, "+").replace(/_/g, "/")
    const json = Buffer.from(base64, "base64").toString("utf8")
    return JSON.parse(json) as Record<string, unknown>
  } catch {
    return undefined
  }
}

function authToChatGPTAccountID(auth: unknown): string | undefined {
  if (!auth || typeof auth !== "object") return undefined
  const input = auth as Record<string, unknown>
  if (typeof input.accountId === "string") return input.accountId
  if (typeof input.accountID === "string") return input.accountID
  if (typeof input.access === "string") {
    const payload = decodeJwtPayload(input.access)
    const authObj = payload?.["https://api.openai.com/auth"]
    if (authObj && typeof authObj === "object") {
      const id = (authObj as Record<string, unknown>).chatgpt_account_id
      if (typeof id === "string") return id
    }
  }
  return undefined
}

function authToEmail(auth: unknown): string | undefined {
  if (!auth || typeof auth !== "object") return undefined
  const input = auth as Record<string, unknown>
  if (typeof input.email === "string" && input.email.length > 0) return input.email
  if (typeof input.access === "string") {
    const payload = decodeJwtPayload(input.access)
    const profile = payload?.["https://api.openai.com/profile"]
    if (profile && typeof profile === "object") {
      const email = (profile as Record<string, unknown>).email
      if (typeof email === "string" && email.length > 0) return email
    }
  }
  return undefined
}

function providerBaseURL(provider: any): string {
  const opt = provider?.options
  if (opt && typeof opt.baseURL === "string") return opt.baseURL
  const firstModel = provider?.models?.[Object.keys(provider.models ?? {})[0] ?? ""]
  if (firstModel?.api?.url && typeof firstModel.api.url === "string") return firstModel.api.url
  return "https://api.openai.com/v1"
}

function shortHash(input: string) {
  return createHash("sha256").update(input).digest("hex").slice(0, 10)
}

function normalizeIDFragment(input: string) {
  return input.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48)
}

function authFingerprint(
  providerID: string,
  mode: "oauth" | "other",
  apiKey: string,
  accountID?: string,
  userEmail?: string,
) {
  const identity = accountID || userEmail || ""
  return `${providerID}|${mode}|${identity}|${shortHash(apiKey)}`
}

function baseAccountID(
  providerID: string,
  accountID: string | undefined,
  userEmail: string | undefined,
  apiKey: string,
) {
  if (userEmail) {
    const emailPart = normalizeIDFragment(userEmail)
    if (emailPart) return `${providerID}:${emailPart}`
  }
  if (accountID) {
    const acctPart = normalizeIDFragment(accountID)
    if (acctPart) return `${providerID}:${acctPart}`
  }
  return `${providerID}:${shortHash(apiKey)}`
}

function uniqueAccountID(store: StoreFile, preferredID: string, fingerprint: string) {
  const existing = store.accounts.find((a) => a.id === preferredID)
  if (!existing || existing.auth_fingerprint === fingerprint) return preferredID
  for (let i = 2; i < 1000; i++) {
    const candidate = `${preferredID}-${i}`
    const hit = store.accounts.find((a) => a.id === candidate)
    if (!hit || hit.auth_fingerprint === fingerprint) return candidate
  }
  return `${preferredID}-${shortHash(fingerprint)}`
}

function upsertAccount(
  store: StoreFile,
  providerID: string,
  provider: any,
  apiKey: string,
  mode: "oauth" | "other",
  accountID?: string,
  userEmail?: string,
) {
  const resolvedBaseURL =
    providerID === "openai" && mode === "oauth" ? "https://chatgpt.com/backend-api" : providerBaseURL(provider)
  const fingerprint = authFingerprint(providerID, mode, apiKey, accountID, userEmail)
  const existing = store.accounts.find(
    (x) =>
      x.auth_fingerprint === fingerprint ||
      (x.provider_id === providerID && !x.auth_fingerprint && x.id === providerID),
  )
  if (existing) {
    existing.enabled = true
    existing.disabled_reason = undefined
    existing.base_url = resolvedBaseURL
    existing.api_key = apiKey
    existing.auth_mode = mode
    existing.auth_fingerprint = fingerprint
    existing.chatgpt_account_id = accountID
    existing.user_email = userEmail
    existing.label = provider?.name ?? providerID
    return
  }

  const preferredID = baseAccountID(providerID, accountID, userEmail, apiKey)
  const accountIDValue = uniqueAccountID(store, preferredID, fingerprint)
  const next: Account = {
    id: accountIDValue,
    provider_id: providerID,
    label: provider?.name ?? providerID,
    auth_mode: mode,
    auth_fingerprint: fingerprint,
    enabled: true,
    base_url: resolvedBaseURL,
    api_key: apiKey,
    chatgpt_account_id: accountID,
    user_email: userEmail,
    cooldown_until: 0,
    last_used_at: 0,
    last_switch_reason: "discovered",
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
  }
  store.accounts.push(next)
}

function extractModelID(init: RequestInit | undefined): string | undefined {
  if (!init?.headers) return undefined
  const headers = new Headers(init.headers)
  return headers.get("x-opencode-model") ?? undefined
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms))
}

function cloneBody(body: ArrayBuffer | undefined): ArrayBuffer | undefined {
  if (!body) return undefined
  return body.slice(0)
}

function accountBadge(account: Account | undefined): string {
  if (!account) return "unknown"
  if (account.user_email) return `${account.id} <${account.user_email}>`
  return account.id
}

async function normalizeRequest(input: RequestInfo | URL, init?: RequestInit) {
  const req = new Request(input, init)
  const method = req.method
  const headers = new Headers(req.headers)
  let body: ArrayBuffer | undefined

  if (method !== "GET" && method !== "HEAD") {
    body = await req.arrayBuffer()
  }

  return {
    url: toURL(input),
    initTemplate: {
      method,
      headers,
      body,
      redirect: init?.redirect,
      referrer: init?.referrer,
      referrerPolicy: init?.referrerPolicy,
      mode: init?.mode,
      credentials: init?.credentials,
      cache: init?.cache,
      integrity: init?.integrity,
      keepalive: init?.keepalive,
      signal: init?.signal,
    },
  }
}

async function lbFetch(inputCtx: PluginInput, requestInput: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  if (!isOpenAIRequest(requestInput)) return fetch(requestInput, init)

  const normalized = await normalizeRequest(requestInput, init)
  const started = Date.now()
  const mode = readMode()
  const attemptsMax = maxAttempts()
  let warnedAllCoolingDown = false
  let lastStatus: number | null = null
  let lastURL: string | null = null

  for (let attempt = 1; attempt <= attemptsMax; attempt++) {
    const now = Date.now()
    const store = await loadStore()
    await trace("lb.attempt", {
      attempt,
      attemptsMax,
      mode,
      path: normalized.url.pathname,
    })

    refreshExpiredCooldowns(store, now)
    if (mode !== "lb_no_quota") {
      await maybeRefreshQuota(store, now)
      resetStaleQuotaFallback(store, now)
    }

    const selection = selectAccount(store, extractModelID(init), now)
    if (selection.index < 0) {
      const waitMs = minCooldownMs(store, now)
      const maxWaitMs = Math.max(1, store.quota.max_wait_seconds) * 1000
      await trace("lb.no_healthy", { waitMs, maxWaitMs, elapsedMs: now - started, attempt })
      if (!warnedAllCoolingDown) {
        warnedAllCoolingDown = true
        if (telemetryEnabled(mode)) {
          await toast(inputCtx, `All accounts cooling down. Retrying in ${Math.ceil(waitMs / 1000)}s`, "warning")
        }
      }
      if (attempt >= attemptsMax || now-started+waitMs > maxWaitMs) {
        throw new Error(`all accounts unavailable after ${attempt} attempts`)
      }
      await sleep(Math.min(waitMs, 1000))
      continue
    }

    const account = store.accounts[selection.index]
    const isFirstPick = store.state.message_counter === 0
    if (isFirstPick && !initialPickToastShown && telemetryEnabled(mode)) {
      initialPickToastShown = true
      await toast(inputCtx, `LB pick: ${accountBadge(account)} (${store.policy.mode})`)
    }
    if (!account.api_key) {
      await trace("lb.account.missing_auth", { accountID: account.id, providerID: account.provider_id })
      account.enabled = false
      account.disabled_reason = "missing-auth"
      await saveStore(store)
      if (attempt >= attemptsMax) throw new Error(`missing auth for provider ${account.provider_id}`)
      continue
    }
    const [rewrittenURL, rewrittenInit] = rewriteForAccount(
      normalized.url,
      {
        ...normalized.initTemplate,
        headers: new Headers(normalized.initTemplate.headers),
        body: cloneBody(normalized.initTemplate.body),
      },
      account,
    )

    await trace("lb.fetch", {
      attempt,
      providerID: account.provider_id,
      accountID: account.id,
      url: rewrittenURL.toString(),
    })
    lastURL = rewrittenURL.toString()
    const response = await withTimeout("lb fetch", 20_000, () => fetch(rewrittenURL, rewrittenInit))
    lastStatus = response.status
    await trace("lb.fetch.response", {
      attempt,
      providerID: account.provider_id,
      accountID: account.id,
      status: response.status,
    })

    if (response.ok) {
      warnedAllCoolingDown = false
      const previousAccount = store.accounts[store.state.active_index]
      if (selection.switched) {
        store.state.last_rotation_at = now
        if (telemetryEnabled(mode)) {
          await logEvent(inputCtx, "openai-lb switch", {
            selected_account_id: account.id,
            policy_mode: store.policy.mode,
            score_current: selection.score,
            score_best: selection.bestScore,
            switch_reason: selection.switchReason,
          })
          await toast(
            inputCtx,
            `LB switch: ${accountBadge(previousAccount)} -> ${accountBadge(account)} (${selection.switchReason})`,
          )
        }
      }
      account.last_used_at = now
      account.last_switch_reason = selection.switchReason
      store.state.active_index = selection.index
      const modelID = extractModelID(init)
      if (modelID) store.state.active_index_by_model[modelID] = selection.index
      store.state.message_counter += 1
      await saveStore(store)
      return response
    }

    if (isRateLimit(response) || isRetryable5xx(response)) {
      const cooldown = parseRetryAfter(response) ?? defaultBackoffMs(response)
      account.cooldown_until = now + cooldown
      account.last_switch_reason = `http-${response.status}`
      await saveStore(store)
      if (attempt >= attemptsMax) return response
      continue
    }

    if (isAuthFailure(response)) {
      account.enabled = false
      account.disabled_reason = `http-${response.status}`
      await saveStore(store)
      return response
    }

    return response
  }
  throw new Error(
    `lb failed after ${attemptsMax} attempts${lastStatus ? ` (last_status=${lastStatus})` : ""}${lastURL ? ` url=${lastURL}` : ""}`,
  )
}

async function injectRawOutput(client: PluginInput["client"], sessionID: string, output: string) {
  await client.session.prompt({
    path: { id: sessionID },
    body: {
      noReply: true,
      parts: [{ type: "text", text: output, ignored: true }],
    },
  })
}

function isAuthLoginCommand(name: string, argumentsText: string) {
  const normalizedName = name.trim().toLowerCase()
  const normalizedArgs = argumentsText.trim().toLowerCase()
  if (normalizedName === "auth.login" || normalizedName === "auth-login") return true
  if (normalizedName === "auth" && (normalizedArgs === "login" || normalizedArgs.startsWith("login "))) return true
  return normalizedName.includes("auth") && normalizedName.includes("login")
}

async function warmupProviderForAuthCapture(inputCtx: PluginInput, providerID: string) {
  const providers = await inputCtx.client.provider.list({}).catch(() => undefined)
  const payload = providers?.data
  if (!payload) return false
  const provider = payload.all.find((item) => item.id === providerID)
  if (!provider) return false
  const preferred = payload.default?.[providerID]
  const modelID = (preferred && provider.models?.[preferred] ? preferred : Object.keys(provider.models ?? {})[0]) ?? ""
  if (!modelID) return false
  await inputCtx.client.tool.list({ query: { provider: providerID, model: modelID } }).catch(() => undefined)
  return true
}

async function autoCaptureOnAuthLogin(inputCtx: PluginInput, providerID: string) {
  // Run a short retry loop because command completion and auth state writes can race.
  for (let attempt = 1; attempt <= 3; attempt++) {
    const ok = await warmupProviderForAuthCapture(inputCtx, providerID)
    await trace("auth.auto_capture.attempt", { providerID, attempt, ok })
    if (ok) return
    await sleep(800)
  }
}

async function handleSlashCommand(command: string, argumentsText: string): Promise<string | null> {
  if (command === "lb-status") {
    return await LBStatusTool.execute({}, {} as any)
  }
  if (command === "lb-policy") {
    const mode = argumentsText.trim()
    if (!mode) return "usage: /lb-policy <sticky|round_robin_message|round_robin_time|usage_balanced>"
    return await LBPolicyTool.execute({ mode: mode as any }, {} as any)
  }
  if (command === "lb-pin") {
    const accountID = argumentsText.trim()
    if (!accountID) return "usage: /lb-pin <account-id>"
    return await LBPinTool.execute({ account_id: accountID }, {} as any)
  }
  if (command === "lb-forget") {
    const accountID = argumentsText.trim()
    if (!accountID) return "usage: /lb-forget <account-id>"
    return await LBForgetTool.execute({ account_id: accountID }, {} as any)
  }
  if (command === "lb-auth-list") {
    return await LBAuthListTool.execute({}, {} as any)
  }
  if (command === "lb-unpin") {
    return await LBUnpinTool.execute({}, {} as any)
  }
  return null
}

function createProviderHook(providerID: string): Plugin {
  return async (input) => ({
    config: async (config) => {
      if (providerID !== "openai") return
      config.command ??= {}
      for (const [name, def] of Object.entries(LB_COMMANDS)) {
        config.command[name] ??= { ...def }
      }
    },
    auth: {
      provider: providerID,
      methods: [
        {
          type: "api",
          label: "Use existing provider connection",
        },
      ],
      loader: async (_auth, provider) => {
        const mode = readMode()
        registerAuthResolver(providerID, async () => {
          const auth = await _auth().catch(() => undefined)
          const apiKey = authToKey(auth)
          if (!apiKey) return undefined
          const authMode = authType(auth) === "oauth" ? "oauth" : "other"
          const chatgptAccountID = authToChatGPTAccountID(auth)
          const userEmail = authToEmail(auth)
          const baseURL =
            providerID === "openai" && authMode === "oauth" ? "https://chatgpt.com/backend-api" : providerBaseURL(provider)
          return {
            apiKey,
            mode: authMode,
            chatgptAccountID,
            userEmail,
            baseURL,
          } satisfies RuntimeAuthState
        })
        await trace("loader.enter", { providerID, mode })
        const response = await withTimeout("auth.loader", 2000, async () => {
          const baseURL = provider.options?.baseURL ?? provider.models?.[Object.keys(provider.models)[0] ?? ""]?.api?.url

          if (mode === "off" || mode === "commands_only") {
            return {}
          }

          if (mode === "loader_passthrough") {
            return {
              apiKey: "opencode-openai-lb-auth",
              ...(typeof baseURL === "string" ? { baseURL } : {}),
              fetch: async (requestInput: RequestInfo | URL, init?: RequestInit) => {
                await trace("loader_passthrough.fetch", { providerID, url: toURL(requestInput).toString() })
                return fetch(requestInput, init)
              },
            }
          }

          const store = await loadStore()
          const runtimeAuth = await refreshProviderAuth(providerID)
          if (runtimeAuth?.apiKey) {
            upsertAccount(
              store,
              providerID,
              provider,
              runtimeAuth.apiKey,
              runtimeAuth.mode,
              runtimeAuth.chatgptAccountID,
              runtimeAuth.userEmail,
            )
            await saveStore(store)
          }

          return {
            apiKey: "opencode-openai-lb-auth",
            ...(typeof baseURL === "string" ? { baseURL } : {}),
            fetch: async (requestInput: RequestInfo | URL, init?: RequestInit) => lbFetch(input, requestInput, init),
          }
        })
        await trace("loader.exit", { providerID, mode })
        return response
      },
    },
    tool: {
      lb_status: LBStatusTool,
      lb_policy: LBPolicyTool,
      lb_pin: LBPinTool,
      lb_forget: LBForgetTool,
      lb_auth_list: LBAuthListTool,
      lb_unpin: LBUnpinTool,
    },
    "command.execute.before": async (event) => {
      const output = await handleSlashCommand(event.command, event.arguments)
      if (output === null) return
      await injectRawOutput(input.client, event.sessionID, output)
      handled()
    },
    event: async ({ event }) => {
      if (providerID !== "openai") return
      if (event.type !== "command.executed") return
      if (!isAuthLoginCommand(event.properties.name, event.properties.arguments)) return
      await trace("auth.auto_capture.trigger", {
        providerID,
        command: event.properties.name,
        arguments: event.properties.arguments,
      })
      await autoCaptureOnAuthLogin(input, providerID)
    },
  })
}

export const OpenAILBOpenAI = createProviderHook("openai")
export const OpenAILBOpenRouter = createProviderHook("openrouter")
export const OpenAILBXAI = createProviderHook("xai")
export const OpenAILBMistral = createProviderHook("mistral")
export const OpenAILBGroq = createProviderHook("groq")
export const OpenAILBDeepInfra = createProviderHook("deepinfra")
export const OpenAILBCerebras = createProviderHook("cerebras")
export const OpenAILBCohere = createProviderHook("cohere")
export const OpenAILBTogetherAI = createProviderHook("togetherai")
export const OpenAILBPerplexity = createProviderHook("perplexity")

const plugin = OpenAILBOpenAI
export default plugin
