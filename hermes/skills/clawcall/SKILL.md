---
name: clawcall
description: Place real US +1 phone calls through ClawCall's MCP tools (mcp__clawcall__*), stay on the call with track_call, and answer the phone agent's live questions. Not for non-US calls.
version: 2.0.0
homepage: https://clawcall.dev
license: MIT
metadata: {"hermes":{"plugin":"clawcall","mcp_url":"https://api.clawcall.dev/mcp","auth":"oauth","scopes":["calls:read","calls:write"]}}
---

# ClawCall for Hermes Agent

ClawCall gives you a real US phone line. Its tools come from ClawCall's hosted MCP server, so in Hermes they are named `mcp__clawcall__<tool>` (`mcp__clawcall__place_call`, `mcp__clawcall__track_call`, and so on).

## If the tools are missing

When no `mcp__clawcall__*` tools are available, ClawCall is not connected yet. Tell the user to add this to `~/.hermes/config.yaml`, run `hermes mcp login clawcall`, and start a new session:

```yaml
mcp_servers:
  clawcall:
    url: "https://api.clawcall.dev/mcp"
    auth: oauth
    trust: untrusted
```

If the tools exist but a call fails with a sign-in error, ask the user to run `hermes mcp login clawcall` again.

## Place a call and stay on it

1. Read `get_calling_guide` with `topic: "outbound"` and `call_format: "structured"` for the current request format before your first call in a session.
2. Call `place_call` with `to`, `recipient`, `on_behalf_of`, `goal`, `authority`, `delegation: true` and `handoff: {"enabled": true}`. Write every phone number as `+1XXXXXXXXXX` with no spaces or punctuation. Use `handoff: {"enabled": false}` only when the user should not be rung. Put everything the call needs in `facts` and `questions`: the phone agent knows only what the request holds. Unless the user turned approvals off, Hermes shows them every field and asks before the call is placed.
3. Call `track_call` with the returned `call_id` right away, and call it again after every result until the event is `ended`:
   - `waiting`: call `track_call` again.
   - `request`: the phone agent is asking you something while the other side waits. Check your tools or files for a few seconds, then call `track_call` with `reply: {"request_id": "...", "text": "..."}`. Put the answer first and keep names, numbers and dates exact. Approve only what the user approved. If you need the user, send `"final": false` first, ask them, then reply with the same `request_id`.
   - `taken_over`: a person has the call now. Stop answering; keep calling `track_call` only to learn when it ends.
   - `superseded`: another `track_call` owns this call. Stop here.
   - `ended`: stop calling `track_call`.
4. Read `get_call_transcript` and tell the user what happened: confirmed facts, commitments made, blockers, unanswered requests, and any replies that never reached the call. `outcome` is the phone network's result (answered, no answer, busy), not whether the goal succeeded.

Replies on `track_call` run without a prompt: they answer questions inside a call the user already approved.

## Other tools

- `get_balance`: plan and remaining trial allowance. Safe to call without placing a call.
- `get_call`, `list_calls`, `get_call_transcript`: call state and history.
- `get_recording`: a temporary recording link. Once it expires the tool returns `recording_link_expired`; the transcript stays readable.
- `hangup_call`: ends a call. Hermes asks first.
- `get_call_settings`, `update_call_settings`: saved voice and inbound answering settings. Changes ask first.

## Limits

- US +1 numbers only. The plugin refuses non-US, emergency and N11 (911, 988, 211 to 811) and premium-rate (900, 976) numbers before anything is sent.
- One outbound call at a time per account. Fair use, no bulk or automated outreach.
- 42 languages: pass `language` when the other side prefers one other than English.
- Texting exists only on ClawCall business lines, through the business MCP endpoint (`https://api.clawcall.dev/mcp/business`). The personal endpoint has no texting tools.
- The phone agent says it is an AI when asked.
- Free trial: 30 calls or 30 minutes, whichever comes first, no card. Plans: $8.99/mo Unlimited, $14.99/mo Unlimited Reserve (your own number), $18.99/mo Unlimited Reserve Plus (also answers calls to that number).
