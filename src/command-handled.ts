export const COMMAND_HANDLED_SENTINEL = "__OPENCODE_LB_COMMAND_HANDLED__"

export function handled(): never {
  throw new Error(COMMAND_HANDLED_SENTINEL)
}
