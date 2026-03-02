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
