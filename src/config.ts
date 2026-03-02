type ConfigLike = {
  command?: Record<
    string,
    {
      template: string
      description?: string
      agent?: string
      model?: string
      subtask?: boolean
    }
  >
  [key: string]: unknown
}

export const LB_COMMANDS: NonNullable<ConfigLike["command"]> = {
  "lb-status": {
    description: "Show OpenAI LB status",
    template: "/lb-status",
  },
  "lb-policy": {
    description: "Set LB policy: sticky|round_robin_message|round_robin_time|usage_balanced",
    template: "/lb-policy $ARGUMENTS",
  },
  "lb-pin": {
    description: "Pin LB to an account id",
    template: "/lb-pin $ARGUMENTS",
  },
  "lb-unpin": {
    description: "Remove LB pin",
    template: "/lb-unpin",
  },
  "lb-debug": {
    description: "Show LB debug mode and trace path",
    template: "/lb-debug",
  },
}

export function mergeLBCommands(config: ConfigLike): { changed: boolean; next: ConfigLike } {
  const next: ConfigLike = { ...config, command: { ...(config.command ?? {}) } }
  let changed = false

  for (const [name, def] of Object.entries(LB_COMMANDS)) {
    const existing = next.command?.[name]
    if (
      existing &&
      existing.template === def.template &&
      (existing.description ?? "") === (def.description ?? "")
    ) {
      continue
    }
    next.command![name] = { ...def }
    changed = true
  }

  return { changed, next }
}
