# ClawCall (Hermes Agent Marketplace listing)

Updated 2026-12-14. Facts checked against ClawCall's server code, `clawcall.dev/pricing`, and `NousResearch/hermes-agent` (`plugin-catalog/README.md`, the MCP, hooks and plugin docs).

## Marketplace card summary

**Name:** `clawcall`  
**Title:** `ClawCall`  
**Category:** `voice`  
**Version:** `"2.0.1"`  
**Requires Hermes:** `">=0.23.0"`

## What ClawCall does

Hermes Agent has no built-in phone line. ClawCall gives it one through ClawCall's hosted MCP server (`https://api.clawcall.dev/mcp`, OAuth 2.1, Streamable HTTP). Hermes places a call with `place_call`, stays on it with `track_call`, and answers the phone agent's questions while the other side waits. The phone agent dials, navigates phone menus, waits on hold, leaves voicemail when instructed, rings you in when a decision is yours, and Hermes reports back from the transcript.

This plugin adds no tools and holds no credentials. It registers a `pre_tool_call` hook that checks every ClawCall MCP tool call, and the `clawcall` skill that teaches Hermes the call loop. You add the MCP server yourself and sign in with `hermes mcp login clawcall`:

```yaml
mcp_servers:
  clawcall:
    url: "https://api.clawcall.dev/mcp"
    auth: oauth
    trust: untrusted
```

Key facts:

- **Countries:** US +1 numbers only (does not call Canada or other countries).
- **Languages:** 42 languages.
- **Pricing:** Free trial of 14 days, 30 calls or 60 minutes, whichever comes first, counting calls you make and calls you get. Then the Personal plan is $18.99/mo: unlimited calls, your own number, and an assistant that answers it. Sign-up asks for a card, and some people can skip that step. With a card on file, the plan starts and charges $18.99 when the trial ends, which is sooner if it's used up. Accounts opened on an earlier plan keep it and its price.
- **Fair use and limits:** Fair use applies; no bulk or automated outreach. One outbound call at a time per account.
- **Texting:** only on ClawCall business lines, through `https://api.clawcall.dev/mcp/business`. The personal server has no texting tools.
- **No carrier setup:** You do not need your own Twilio, Bland, or Vapi account.

## Full third-party service and safety disclosure

Real US +1 phone calls from Hermes Agent through ClawCall's hosted MCP server, without a Twilio, Bland, or Vapi account. Hermes places a call with place_call and stays on it with track_call, answering the phone agent's questions while the other side waits; ClawCall dials, navigates phone menus, waits on hold, leaves voicemail when instructed, and can ring you in for decisions. Free trial, then $18.99/mo. This plugin adds no tools and holds no credentials: you add ClawCall's MCP server (https://api.clawcall.dev/mcp, auth: oauth, trust: untrusted) and sign in with hermes mcp login clawcall. It registers a pre_tool_call hook and the clawcall skill. Disclosure: Hermes sends destination numbers, call instructions, replies during calls, and settings changes over HTTPS only to api.clawcall.dev (/mcp, and /mcp/business for business accounts); calls are billed to your ClawCall account ($18.99/mo Personal plan after a free trial, earlier plans at their own price; fair use, no bulk outreach, one call at a time, 42 languages; texting only on business lines). The hook asks through Hermes's approval gate before place_call, showing every detail of the call (destination, recipient, goal, authority, facts it may share, questions, calling line, every hand-off contact, the voicemail instruction) with a rule_key over the whole request, and before hangup_call and every other tool that changes something; track_call replies and read tools run without its prompt. Non-US, emergency/N11, and premium-rate (900/976) numbers are refused before anything is sent; allowed_numbers covers the destination and every hand-off contact and refuses every call if an entry is not a valid US +1 number; unattended cron runs refuse calls outside it and every other change. The plugin writes nothing to disk (OAuth tokens are stored by Hermes's MCP login); recording links are temporary; no HIPAA/PCI/SOC 2 claims; the voice agent says it is an AI when asked. Standard library only; no shell commands, child processes, telemetry, or self-updater.

## Capabilities

- **Tools:** none. ClawCall's tools come from its MCP server and appear in Hermes as `mcp__clawcall__<tool>`.
- **Hook:** `pre_tool_call`. Asks before `place_call` (every detail of the call, with a `rule_key` over the whole request), `hangup_call` and every other tool that changes something; lets `track_call` and read tools through; refuses non-US, emergency/N11 and premium-rate numbers and numbers outside `allowed_numbers`; refuses changes in unattended cron runs.
- **Bundled skill:** `skills/clawcall/SKILL.md` (registered via `ctx.register_skill`).
- **Environment variables:** none. Sign-in is Hermes's MCP OAuth login.

## Why a native plugin and not a portable MCP package

Hermes's catalog also takes Agent Plugins v1 packages (`plugin.json` + `mcp.json`), which declare an MCP server but load no Python, so they cannot register hooks. When a directory has both, `plugin.yaml` wins. A native plugin cannot register an MCP server. So this plugin ships the hook and the skill, and the MCP server is one block in `config.yaml`. A portable package would lose the local number checks, the allowlist and the per-call approval key; Hermes's own `trust: untrusted` prompt would be the only gate.

## Publishing steps for `NousResearch/hermes-agent`

1. **Publish this directory** to `hermes/` in `https://github.com/ClawCall-Dev/ClawCall` and record the exact 40-character commit SHA (`git rev-parse HEAD`).
2. **Validate locally against the catalog CI check:**
   ```bash
   hermes plugins validate /path/to/hermes --install-deps
   ```
3. **Open a PR to `NousResearch/hermes-agent`:**
   - Copy `plugin-catalog-entry.yaml` over `plugin-catalog/clawcall.yaml`.
   - Replace both 40-character placeholders (`sha` and the commit in `image`) with the published SHA.
   - Keep `tier: community`.
   - Include the disclosure paragraph above in the PR description.
4. **Verify after merge:** confirm `https://hermes-agent.nousresearch.com/marketplace/clawcall` renders, then test `hermes plugins install clawcall`, the `config.yaml` block above, and `hermes mcp login clawcall`.
