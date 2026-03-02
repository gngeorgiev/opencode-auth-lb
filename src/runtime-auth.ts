import type { StoreFile } from "./types.js"

export type RuntimeAuthState = {
  apiKey: string
  mode: "oauth" | "other"
  baseURL: string
  chatgptAccountID?: string
  userEmail?: string
}

type Resolver = () => Promise<RuntimeAuthState | undefined>

const authByProvider = new Map<string, RuntimeAuthState>()
const resolverByProvider = new Map<string, Resolver>()

export function setProviderAuth(providerID: string, auth: RuntimeAuthState) {
  authByProvider.set(providerID, auth)
}

export function registerAuthResolver(providerID: string, resolver: Resolver) {
  resolverByProvider.set(providerID, resolver)
}

export async function refreshProviderAuth(providerID: string): Promise<RuntimeAuthState | undefined> {
  const resolver = resolverByProvider.get(providerID)
  if (!resolver) return authByProvider.get(providerID)
  const next = await resolver().catch(() => undefined)
  if (next?.apiKey) {
    authByProvider.set(providerID, next)
    return next
  }
  return authByProvider.get(providerID)
}

export async function hydrateStoreAuth(store: StoreFile, forceRefresh = false) {
  const providerIDs = [...new Set(store.accounts.map((a) => a.provider_id))]
  for (const providerID of providerIDs) {
    const auth = forceRefresh ? await refreshProviderAuth(providerID) : authByProvider.get(providerID) ?? (await refreshProviderAuth(providerID))
    if (!auth?.apiKey) continue
    for (const account of store.accounts) {
      if (account.provider_id !== providerID) continue
      account.api_key = auth.apiKey
      account.base_url = auth.baseURL
      if (auth.chatgptAccountID) account.chatgpt_account_id = auth.chatgptAccountID
      if (auth.userEmail) account.user_email = auth.userEmail
    }
  }
}
