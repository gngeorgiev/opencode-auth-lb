export type PolicyMode = "sticky" | "round_robin_message" | "round_robin_time" | "usage_balanced"

export type PolicyScoreWeights = {
  daily: number
  weekly: number
}

export type PolicyConfig = {
  mode: PolicyMode
  delta_percent: number
  round_robin_messages: number
  round_robin_minutes: number
  weights: PolicyScoreWeights
}

export type QuotaConfig = {
  refresh_interval_minutes: number
  refresh_interval_messages: number
  cache_ttl_minutes: number
  max_wait_seconds: number
}

export type State = {
  active_index: number
  active_index_by_model: Record<string, number>
  last_rotation_at: number
  message_counter: number
  pinned_account_id: string | null
  last_discovery_at: number
}

export type AccountQuota = {
  daily_limit: number
  daily_used: number
  daily_reset_at: number
  weekly_limit: number
  weekly_used: number
  weekly_reset_at: number
  last_sync_at: number
  last_sync_message_counter: number
  source: string
}

export type Account = {
  id: string
  provider_id: string
  label: string
  auth_mode?: "oauth" | "other"
  auth_fingerprint?: string
  enabled: boolean
  base_url: string
  api_key: string
  chatgpt_account_id?: string
  user_email?: string
  cooldown_until: number
  last_used_at: number
  last_switch_reason: string
  disabled_reason?: string
  quota: AccountQuota
}

export type StoreFile = {
  version: number
  policy: PolicyConfig
  quota: QuotaConfig
  state: State
  accounts: Account[]
}

export type Selection = {
  index: number
  score: number
  bestScore: number
  switched: boolean
  switchReason: string
}

export type ConnectedProviderModel = {
  api?: {
    npm?: string
    url?: string
  }
  provider?: {
    npm?: string
  }
}

export type ConnectedProvider = {
  id: string
  name: string
  key?: string
  options?: Record<string, unknown>
  models: Record<string, ConnectedProviderModel>
}

export const DEFAULT_STORE: StoreFile = {
  version: 1,
  policy: {
    mode: "usage_balanced",
    delta_percent: 10,
    round_robin_messages: 5,
    round_robin_minutes: 15,
    weights: { daily: 60, weekly: 40 },
  },
  quota: {
    refresh_interval_minutes: 10,
    refresh_interval_messages: 10,
    cache_ttl_minutes: 30,
    max_wait_seconds: 300,
  },
  state: {
    active_index: 0,
    active_index_by_model: {},
    last_rotation_at: 0,
    message_counter: 0,
    pinned_account_id: null,
    last_discovery_at: 0,
  },
  accounts: [],
}
