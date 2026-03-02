# opencode-openai-lb-auth

Native OpenCode plugin (TypeScript) that load-balances OpenAI-compatible requests across connected providers/accounts in the same session.

## What it does

- Hooks into provider `auth.loader` and injects a custom `fetch`.
- Auto-discovers providers and keeps a plugin-owned multi-account credential store for repeated logins.
- Supports policies:
  - `sticky`
  - `round_robin_message`
  - `round_robin_time`
  - `usage_balanced` (daily/weekly normalized remaining + hysteresis)
- In `usage_balanced`, quota refresh is triggered by either:
  - refresh interval in minutes
  - number of successful messages since last quota sync
- Handles failover and cooldown persistence on `429`/`5xx`.
- Disables account on `401`/`403`.
- For OpenAI OAuth accounts, routes requests to `chatgpt.com/backend-api/codex/responses`.
- Persists state + plugin-managed credentials to:
  - `~/.local/share/opencode/openai-lb-accounts.json`
- Registers slash commands automatically:
  - `/lb-status`
  - `/lb-policy <mode>`
  - `/lb-pin <account-id>`
  - `/lb-forget <account-id>`
  - `/lb-auth-list`
  - `/lb-unpin`

## Install

```bash
npm install
npm run build
```

## Commands

These slash commands are backed by plugin tools (`lb_status`, `lb_policy`, `lb_pin`, `lb_unpin`) and intercepted in `command.execute.before`, so execution is internal plugin logic, not ad-hoc model text generation.

### `/lb-status`

Shows current load-balancer state and per-account quota usage:

- active account marker (`*`)
- account id + provider id
- account email (when available from OpenAI OAuth token)
- computed score (for policy comparisons)
- cooldown status (`ready` or remaining seconds)
- quota bars (`daily`, `weekly`) with `% left`
- reset countdown (`resets in ...`)
- only settings relevant to current mode

Example:

```text
mode=usage_balanced
pinned=none
delta_percent=10
weights=daily:60,weekly:40
quota_refresh_minutes=10
quota_refresh_messages=10
* openai <you@example.com> (openai) score=0.640 ready
  daily : ███████████████████░ 92.0% left (resets in 5h 3m)
  weekly: ███████████░░░░░░░░░ 53.0% left (resets in 2d 9h)
```

### `/lb-policy <mode>`

Changes active routing strategy and persists it to the state file.

Supported modes:

- `sticky`: stay on current account unless it fails
- `round_robin_message`: rotate after `round_robin_messages` successful messages
- `round_robin_time`: rotate after `round_robin_minutes`
- `usage_balanced`: choose by normalized daily+weekly remaining quota (with hysteresis)

`usage_balanced` switching logic:

- score = weighted remaining quota (`daily`, `weekly`)
- switch only when current score drops below best score by `delta_percent` (hysteresis)
- `message_counter` is not used for switching in this mode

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
- `delta_percent = 10`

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

### `/lb-auth-list`

Lists plugin-owned stored accounts, including provider, auth mode, email (if known), readiness/cooldown, and active/pinned markers.

### `/lb-forget <account-id>`

Removes one stored account from the plugin account store.

- clears pin if that account was pinned
- remaps active indexes safely
- account must be re-added with `opencode auth login` if needed again

### Multi-account enrollment (OpenAI)

Run `opencode auth login` repeatedly with different OpenAI accounts.
The plugin auto-captures each successful login into its own account record (no chat prompt required).
If a login does not appear immediately in `/lb-auth-list`, run `/lb-auth-list` again or send one OpenAI request to force a loader refresh.

### Where account IDs come from

Use `/lb-status` and copy the account id shown per row (for example `openai:alice-example.com`, `openai:bob-example.com`, `openrouter:<id>`).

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

You do not need extra manual command wiring; command registrations are injected by the plugin.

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

## Defaults

Default settings (new store or missing keys):

```json
{
  "policy": {
    "mode": "usage_balanced",
    "delta_percent": 10,
    "round_robin_messages": 5,
    "round_robin_minutes": 15,
    "weights": { "daily": 60, "weekly": 40 }
  },
  "quota": {
    "refresh_interval_minutes": 10,
    "refresh_interval_messages": 10,
    "cache_ttl_minutes": 30,
    "max_wait_seconds": 300
  }
}
```

Notes:

- existing values in `~/.local/share/opencode/openai-lb-accounts.json` are preserved
- defaults apply when keys are missing (or for a fresh store)

## Notes

- This is now a real OpenCode plugin; the prior Go sidecar has been removed.
- It supports multi-login for OpenAI by persisting each discovered credential set in the plugin store.
- Credentials are stored in the plugin file with mode `0600`; protect this file as a secret.
