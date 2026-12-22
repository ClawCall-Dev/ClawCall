# ClawCall plugin for Hermes Agent

ClawCall gives Hermes Agent a real US +1 phone line without a Twilio, Bland, or Vapi account. Hermes reaches it through ClawCall's hosted MCP server (`https://api.clawcall.dev/mcp`, OAuth 2.1, Streamable HTTP). There Hermes places a call with `place_call`, stays on it with `track_call`, and answers the phone agent's questions while the other side waits.

This plugin adds no tools and holds no credentials. It adds two things on top of the MCP server:

- a `pre_tool_call` hook that checks every ClawCall tool call before Hermes sends it, and
- the `clawcall` skill, which teaches Hermes the call loop.

Free trial: 14 days, 30 calls or 60 minutes, whichever comes first, counting calls you make and calls you get. Then the Personal plan is $18.99/mo: unlimited calls, your own number, and an assistant that answers it. Sign-up asks for a card, and some people can skip that step. With a card on file, the plan starts and charges $18.99 when the trial ends, which is sooner if it's used up. Accounts opened on an earlier plan keep it and its price. Fair use applies; no bulk or automated outreach. US +1 numbers only. 42 languages. One outbound call at a time per account.

## Setup

1. Install and enable the plugin: `hermes plugins install clawcall`, then make sure `clawcall` is listed under `plugins.enabled` in `~/.hermes/config.yaml`.
2. Add ClawCall's MCP server to `~/.hermes/config.yaml`:

   ```yaml
   mcp_servers:
     clawcall:
       url: "https://api.clawcall.dev/mcp"
       auth: oauth
       trust: untrusted
   ```

3. Run `hermes mcp login clawcall` and sign in to ClawCall in the browser. Hermes keeps the token under `$HERMES_HOME/mcp-tokens/` and refreshes it.
4. Start a new session. The ClawCall tools appear as `mcp__clawcall__place_call`, `mcp__clawcall__track_call`, and so on.

Business accounts with texting add a second server, `clawcall-business`, at `https://api.clawcall.dev/mcp/business` with the same `auth` and `trust`, and run `hermes mcp login clawcall-business`. The plugin checks both server names by default.

### Why `trust: untrusted`

With `trust: untrusted`, Hermes itself asks before each ClawCall tool call, even if this plugin is turned off or fails to load. For read tools and `track_call` you can answer that prompt with **Always**, so Hermes stops asking for them. The plugin still asks, with every detail of the call, before each `place_call` and `hangup_call`, because its prompt is keyed to the exact request. In unattended runs (cron, no one at the terminal), `untrusted` makes Hermes refuse every ClawCall tool. Leave `trust` out (it defaults to `full`) if you want only the plugin's prompts.

## Settings

Set these under `plugins.entries.clawcall.settings` in `~/.hermes/config.yaml`:

| Setting | Default | What it does |
|---|---|---|
| `require_approval` | `true` | Ask before `place_call`, `hangup_call`, and every other tool that changes something. Turning it off keeps the number checks and the cron refusals. |
| `allowed_numbers` | `[]` | US +1 numbers ClawCall may dial or hand a call to. Empty means any US number, after approval. An entry that is not a valid US +1 number refuses every call, so a typo never lifts the limit. |
| `mcp_servers` | `[clawcall, clawcall-business]` | The names you gave ClawCall's MCP servers in `mcp_servers` (case does not matter). The hook checks only tools from these servers, so list every name you use for ClawCall. |

## What the hook checks

The hook runs on every tool from the named servers. Hermes names MCP tools `mcp__<server>__<tool>`; the hook also accepts the older `mcp_<server>_<tool>` form.

- **`place_call`**: the destination, the calling line and every hand-off number (including a legacy `bridge_number`) must be valid US +1 numbers written as `+1XXXXXXXXXX` (Hermes sends the arguments as written, so the prompt shows exactly what is dialed). Non-US numbers (other country codes, Canada and the Caribbean), emergency and N11 numbers (911, 988, 211 to 811), and premium-rate numbers (900, 976) are refused before anything is sent. Every number must be in `allowed_numbers` when that list is set. Then Hermes asks, showing the number, the recipient, the goal, what the call may commit to, the facts it may share, its questions, the calling line, each hand-off contact, the voicemail instruction and whether live lookups are on. The approval key hashes the whole request, so "approve for this session" never covers a call that differs in any field.
- **`hangup_call`** and every other tool that changes something (call settings, contacts and groups, business lines, texts, webhooks): Hermes asks first, showing the arguments.
- **`track_call`** and read tools (`get_balance`, `get_call`, `get_call_transcript`, `list_calls`, `get_recording`, `get_call_settings`, `get_calling_guide`, contact and thread lookups) run without the plugin's prompt. Replies through `track_call` answer questions inside a call you already approved.
- **Unattended runs**: in a scheduled (cron) run nobody can approve, so the hook refuses `place_call` to any number outside `allowed_numbers`, and refuses `hangup_call` and every other tool that changes something. With `require_approval` on, a call to an allowed number still goes through Hermes's approval gate, which follows your `approvals.cron_mode` setting (deny by default).

Hermes treats a hook that errors or times out, and an approval prompt nobody answers, as a refusal. Hermes skips approval prompts in YOLO mode or with `approvals.mode: off`; the number checks and cron refusals still apply. The hook checks the arguments as the model wrote them, so another plugin that rewrites tool arguments after it is outside what it checks.

## Calls, recordings and transcripts

The phone agent says it is an AI when asked. `get_recording` returns a temporary recording link; once it expires, the tool returns `recording_link_expired`, and the transcript stays readable through `get_call_transcript`. The plugin writes nothing to disk: no transcripts, recordings, numbers or tokens. Tokens are stored by Hermes's own MCP login.

Texting exists only on ClawCall business lines, through the business server. The personal server (`/mcp`) has no texting tools.

## Third-party service disclosure

ClawCall is a third-party calling service at `https://clawcall.dev`. Hermes sends destination numbers, call instructions, replies during calls, and settings changes over HTTPS to `https://api.clawcall.dev/mcp` (and `/mcp/business` if you add it), signed in with OAuth. Calls are billed to your ClawCall account. ClawCall makes no HIPAA, PCI, or SOC 2 compliance claims. The plugin uses only the Python 3 standard library and runs no shell commands, child processes, telemetry, or self-updater.

## Tests

Run the offline unit tests (no network, standard library plus PyYAML for the catalog check):

```bash
python3 -m unittest discover -s hermes/test -v
```

Validate with the Hermes catalog admission tool before submitting to `NousResearch/hermes-agent`:

```bash
hermes plugins validate hermes --install-deps
```

See [LISTING.md](./LISTING.md) for the marketplace listing and submission steps.
