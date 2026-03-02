import type { PluginInput } from "@opencode-ai/plugin"

export async function logEvent(input: PluginInput, message: string, extra: Record<string, unknown>) {
  await input.client.app.log({
    body: {
      level: "info",
      message,
      service: "opencode-openai-lb-auth",
      extra,
    },
  })
}

export async function toast(input: PluginInput, message: string, variant: "info" | "warning" | "error" = "info") {
  await input.client.tui.showToast({
    body: {
      title: "OpenAI LB",
      message,
      variant,
    },
  })
}
