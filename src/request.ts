import type { Account } from "./types.js"

export function isOpenAIRequest(input: RequestInfo | URL): boolean {
  const url = toURL(input)
  const host = url.host.toLowerCase()
  if (host.includes("openai.com") || host.includes("chatgpt.com")) return true
  return url.pathname.includes("/v1/") || url.pathname.includes("/backend-api") || url.pathname.includes("/api/codex")
}

export function toURL(input: RequestInfo | URL): URL {
  if (input instanceof URL) return input
  if (typeof input === "string") return new URL(input)
  return new URL(input.url)
}

export function rewriteForAccount(input: RequestInfo | URL, init: RequestInit | undefined, account: Account): [URL, RequestInit] {
  const source = toURL(input)
  const base = new URL(account.base_url)

  const next = new URL(source.toString())
  next.protocol = base.protocol
  next.host = base.host

  const basePath = base.pathname.replace(/\/$/, "")
  const sourcePath = source.pathname

  // ChatGPT backend requires codex responses endpoint instead of /v1/responses.
  if (basePath.includes("/backend-api")) {
    const codexPrefix = basePath.includes("/codex") ? basePath : `${basePath}/codex`
    if (sourcePath.includes("/v1/responses") || sourcePath.includes("/chat/completions")) {
      next.pathname = `${codexPrefix}/responses`
    } else {
      const tail = sourcePath.replace(/^\//, "")
      next.pathname = `${basePath}/${tail}`
    }
  } else if (basePath && basePath !== "/") {
    const normalizedBase = basePath.startsWith("/") ? basePath : `/${basePath}`
    if (sourcePath === normalizedBase || sourcePath.startsWith(`${normalizedBase}/`)) {
      next.pathname = sourcePath
    } else {
      const tail = sourcePath.replace(/^\//, "")
      next.pathname = `${normalizedBase}/${tail}`
    }
  }

  const headers = new Headers(init?.headers)
  headers.delete("authorization")
  headers.delete("Authorization")
  headers.set("authorization", `Bearer ${account.api_key}`)
  if (account.chatgpt_account_id) {
    headers.set("ChatGPT-Account-Id", account.chatgpt_account_id)
  }

  return [next, { ...init, headers }]
}
