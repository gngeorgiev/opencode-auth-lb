import os from "node:os"
import path from "node:path"
import { mkdir, readFile, rename, writeFile } from "node:fs/promises"
import { DEFAULT_STORE, type StoreFile } from "./types.js"

function migrate(input: Partial<StoreFile>): StoreFile {
  const merged: StoreFile = {
    ...DEFAULT_STORE,
    ...input,
    policy: { ...DEFAULT_STORE.policy, ...(input.policy ?? {}) },
    quota: { ...DEFAULT_STORE.quota, ...(input.quota ?? {}) },
    state: { ...DEFAULT_STORE.state, ...(input.state ?? {}) },
    accounts: (input.accounts ?? []).map((account) => ({
      ...account,
      // Never keep persisted secrets in-memory from disk; runtime auth hydration fills these.
      api_key: "",
    })),
  }
  return merged
}

export function defaultStorePath() {
  return path.join(os.homedir(), ".local", "share", "opencode", "openai-lb-accounts.json")
}

export async function loadStore(filePath = defaultStorePath()): Promise<StoreFile> {
  try {
    const raw = await readFile(filePath, "utf8")
    return migrate(JSON.parse(raw) as Partial<StoreFile>)
  } catch {
    return structuredClone(DEFAULT_STORE)
  }
}

export async function saveStore(store: StoreFile, filePath = defaultStorePath()) {
  const next = migrate(store)
  const persisted: StoreFile = {
    ...next,
    accounts: next.accounts.map((account) => ({
      ...account,
      // Persist metadata only. API keys/tokens remain runtime-only.
      api_key: "",
    })),
  }
  await mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 })
  const tmp = `${filePath}.tmp`
  await writeFile(tmp, `${JSON.stringify(persisted, null, 2)}\n`, { mode: 0o600 })
  await rename(tmp, filePath)
}
