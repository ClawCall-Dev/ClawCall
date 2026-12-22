---
name: clawcall
description: Place real US +1 phone calls through ClawCall's MCP tools (mcp__clawcall__*), stay on the call with track_call, and answer the phone agent's live questions. Not for non-US calls.
version: 2.0.1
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
   - `request`: the phone agent is asking you something while the other side waits. Aim to reply within ~10 seconds: keep tool or file lookups focused, and do not run heavy multi-step work (such as store audits, full inbox scans, file edits, or deep research) while someone waits on the line. Acknowledge heavy work in a fast reply and run it after the call ends, because a slow turn blocks `track_call` and queues later requests. Call `track_call` with `reply: {"request_id": "...", "text": "..."}`, put the answer first, keep names, numbers and dates exact, and approve only what the user approved. Only send `"final": false` first (then ask the user and send their answer with the same `request_id`) when they are actively watching chat and can reply within ~15 to 20 seconds; otherwise tell the phone agent to loop the user in (if enabled) or note the details and follow up after the call.
   - `taken_over`: a person has the call now. Stop answering; keep calling `track_call` only to learn when it ends.
   - `superseded`: another `track_call` owns this call. Stop here.
   - `ended`: stop calling `track_call`.
4. Read `get_call_transcript` and tell the user what happened: confirmed facts, commitments made, blockers, unanswered requests, and any replies that never reached the call. `outcome` is the phone network's result (answered, no answer, busy), not whether the goal succeeded.

Replies on `track_call` run without a prompt: they answer questions inside a call the user already approved.

## Inbound calls

On the Personal plan, Unlimited Reserve Plus or business lines, read `get_calling_guide` with `topic: "inbound"` and `call_format: "structured"` (and `topic: "webhooks"` with `call_format: "structured"` if using webhooks) before setting up incoming answering.

- Live lookups (`lookups: true` on a contact group) require an active listener connected via MCP Events (`inbound_call.started`) or a webhook (`connect_webhook` handling `call.started`) that calls `track_call` right away when a call arrives and has real access to the tools or memory it needs (never a stub that replies with a canned fallback).
- If no live listener is running, set `lookups: false` on each answering contact group (not `Passthrough`) with `save_group` so incoming callers are not kept waiting on unanswered lookups.
- Keep inbound lookup replies under ~10 seconds too, and defer multi-step tasks to after the call.

## Other tools

- `get_balance`: plan and remaining trial allowance. Safe to call without placing a call.
- `get_call`, `list_calls`, `get_call_transcript`: call state and history.
- `get_recording`: a temporary recording link. Once it expires the tool returns `recording_link_expired`; the transcript stays readable.
- `hangup_call`: ends a call. Hermes asks first.
- `get_call_settings`, `update_call_settings`: saved outbound voice, time zone, and loop-in preference (`handoff_mode`). Changes ask first.
- `list_groups`, `save_group` (and `list_lines`, `update_line` on business lines): inbound answering settings per contact group. Changes ask first.

## Limits

- US +1 numbers only. The plugin refuses non-US, emergency and N11 (911, 988, 211 to 811) and premium-rate (900, 976) numbers before anything is sent.
- One outbound call at a time per account. Fair use, no bulk or automated outreach.
- 42 languages: pass `language` when the other side prefers one other than English.
- Texting exists only on ClawCall business lines, through the business MCP endpoint (`https://api.clawcall.dev/mcp/business`). The personal endpoint has no texting tools.
- The phone agent says it is an AI when asked.
- Free trial: 14 days, 30 calls or 60 minutes, whichever comes first, counting calls you make and calls you get. Then the Personal plan is $18.99/mo: unlimited calls, your own number, and an assistant that answers it. Sign-up asks for a card, and some people can skip that step. With a card on file, the plan starts and charges $18.99 when the trial ends, which is sooner if it's used up. Accounts opened on an earlier plan keep it and its price. `get_balance` says which plan this account has and what is left; go by that, not by this line.
