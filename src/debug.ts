import os from "node:os"
import path from "node:path"
import { appendFile, mkdir } from "node:fs/promises"

export type DebugMode = "off" | "commands_only" | "loader_passthrough" | "lb_no_quota" | "full"

const MODES = new Set<DebugMode>(["off", "commands_only", "loader_passthrough", "lb_no_quota", "full"])

export function readMode(): DebugMode {
  const raw = (process.env.OPENCODE_LB_MODE ?? "full").trim().toLowerCase()
  if (MODES.has(raw as DebugMode)) return raw as DebugMode
  return "full"
}

export function debugLogPath() {
  return process.env.OPENCODE_LB_DEBUG_LOG ?? path.join(os.homedir(), ".local", "share", "opencode", "openai-lb-debug.log")
}

export async function trace(event: string, fields: Record<string, unknown> = {}) {
  if (process.env.OPENCODE_LB_TRACE === "0") return
  const file = debugLogPath()
  const line = JSON.stringify({ ts: new Date().toISOString(), event, ...fields }) + "\n"
  try {
    await mkdir(path.dirname(file), { recursive: true, mode: 0o700 })
    await appendFile(file, line)
  } catch {
    // never break plugin flow on debug logging failures
  }
}

export function telemetryEnabled(mode: DebugMode) {
  if (process.env.OPENCODE_LB_TELEMETRY === "0") return false
  return mode === "full"
}

export function maxAttempts() {
  const raw = Number(process.env.OPENCODE_LB_MAX_ATTEMPTS ?? "3")
  if (!Number.isFinite(raw) || raw < 1) return 3
  return Math.floor(raw)
}

export async function withTimeout<T>(name: string, ms: number, fn: () => Promise<T>): Promise<T> {
  const timeout = new Promise<never>((_, reject) => {
    setTimeout(() => reject(new Error(`${name} timeout after ${ms}ms`)), ms)
  })
  return (await Promise.race([fn(), timeout])) as T
}
