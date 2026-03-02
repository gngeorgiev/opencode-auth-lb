# opencode-openai-lb-auth

Native OpenCode plugin (TypeScript) that load-balances OpenAI-compatible requests across connected providers/accounts in the same session.

## What it does

- Hooks into provider `auth.loader` and injects a custom `fetch`.
- Auto-discovers connected providers from `client.provider.list()` (no manual account JSON required).
- Supports policies:
  - `sticky`
  - `round_robin_message`
  - `round_robin_time`
  - `usage_balanced` (daily/weekly normalized remaining + hysteresis)
- Handles failover and cooldown persistence on `429`/`5xx`.
- Disables account on `401`/`403`.
- Persists state to:
  - `~/.local/share/opencode/openai-lb-accounts.json`
- Optional commands:
  - `/lb-status`
  - `/lb-policy <mode>`
  - `/lb-pin <account-id>`
  - `/lb-unpin`

## Install

```bash
npm install
npm run build
```

## Commands

These slash commands are backed by plugin tools (`lb_status`, `lb_policy`, `lb_pin`, `lb_unpin`, `lb_debug`) so execution is internal tool logic, not ad-hoc model text generation.

### `/lb-status`

Shows current load-balancer state:

- active account marker (`*`)
- account id + provider id
- computed score (for policy comparisons)
- cooldown status (`ready` or remaining seconds)
- current mode, message counter, and pin state

Example:

```text
mode=usage_balanced
messages=12
pinned=none
* openai (openai) score=0.640 ready
  openrouter (openrouter) score=0.820 cooldown=18s
```

### `/lb-policy <mode>`

Changes active routing strategy and persists it to the state file.

Supported modes:

- `sticky`: stay on current account unless it fails
- `round_robin_message`: rotate after `round_robin_messages` successful messages
- `round_robin_time`: rotate after `round_robin_minutes`
- `usage_balanced`: choose by normalized daily+weekly remaining quota (with hysteresis)

Examples:

```text
/lb-policy sticky
/lb-policy usage_balanced
```

#### Configuring round-robin behavior

`/lb-policy` only selects the mode. The rotation interval is configured in the state file:

- `policy.round_robin_messages` for `round_robin_message`
- `policy.round_robin_minutes` for `round_robin_time`

State file location:

- `~/.local/share/opencode/openai-lb-accounts.json`

Example:

```json
{
  "policy": {
    "mode": "round_robin_message",
    "round_robin_messages": 3,
    "round_robin_minutes": 15,
    "delta_percent": 10,
    "weights": { "daily": 60, "weekly": 40 }
  }
}
```

For time-based rotation:

```json
{
  "policy": {
    "mode": "round_robin_time",
    "round_robin_messages": 5,
    "round_robin_minutes": 10,
    "delta_percent": 10,
    "weights": { "daily": 60, "weekly": 40 }
  }
}
```

Defaults if not set:

- `round_robin_messages = 5`
- `round_robin_minutes = 15`
- `weights = { "daily": 60, "weekly": 40 }`

Weight values are normalized internally, so both `60/40` and `0.6/0.4` behave the same.

### `/lb-pin <account-id>`

Pins routing to one discovered account id.

- while pinned, normal policy selection is bypassed
- failover still occurs if pinned account is unavailable/disabled
- pin is persisted

Example:

```text
/lb-pin openrouter
```

### `/lb-unpin`

Removes manual pin and returns control to the current policy mode.

Example:

```text
/lb-unpin
```

### Where account IDs come from

Use `/lb-status` and copy the account id shown per row (for example `openai`, `openrouter`, `groq`).

## Register in OpenCode

In `opencode.json`:

```json
{
  "plugin": [
    "file:///absolute/path/to/opencode-lb/dist/index.js"
  ]
}
```

Then restart OpenCode.

After restart, the plugin begins balancing immediately for the hooked providers.

## Debug Modes

Use environment variables to isolate freeze points quickly.

- `OPENCODE_LB_MODE`
  - `full` (default): full LB behavior
  - `lb_no_quota`: LB routing without quota fetch
  - `loader_passthrough`: custom loader/fetch only, no LB logic
  - `commands_only`: only slash command handling
  - `off`: plugin effectively disabled
- `OPENCODE_LB_MAX_ATTEMPTS` (default `3`)
- `OPENCODE_LB_TELEMETRY=0` to disable toasts/log API calls
- `OPENCODE_LB_TRACE=0` to disable local trace file
- `OPENCODE_LB_DEBUG_LOG=/custom/path/debug.log` to override trace path

Default trace file:

- `~/.local/share/opencode/openai-lb-debug.log`

Recommended binary-search flow:

1. `OPENCODE_LB_MODE=commands_only`
2. `OPENCODE_LB_MODE=loader_passthrough`
3. `OPENCODE_LB_MODE=lb_no_quota`
4. `OPENCODE_LB_MODE=full`

If freeze starts at a specific step, that subsystem is your culprit.

## Notes

- This is now a real OpenCode plugin; the prior Go sidecar has been removed.
- It works best when providers are connected through OpenCode auth so they are discoverable with usable credentials.
