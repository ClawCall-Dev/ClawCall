# ClawCall for OpenClaw

Connects OpenClaw to [ClawCall](https://clawcall.dev), a hosted voice-calling service that lets your AI agent place real US and Canadian phone calls without a Twilio, Bland, or Vapi account.

ClawCall navigates phone menus, waits on hold, speaks 42 languages, asks your agent mid-call when a question comes up, loops you into the call when a decision is yours, leaves voicemail when instructed, and returns the outcome and captured transcript evidence.

The plugin declares one remote OAuth MCP server (`clawcall` at `https://api.clawcall.dev/mcp`) and one bundled `clawcall` skill. It executes no background code and stores no transcripts or recordings on disk.

If you previously configured a manual MCP server named `clawcall` (`openclaw mcp set clawcall ...`), your manual entry takes precedence. Remove it with `openclaw mcp unset clawcall` to use the plugin's OAuth sign-in.

## Install

From the OpenClaw dashboard, open **Settings -> Plugins**, search for **ClawCall**, and select **Install**.

Or install from the CLI:

```bash
openclaw plugins install @clawcall-dev/clawcall
```

## Sign in

Open **Settings -> Plugins -> ClawCall** in the OpenClaw dashboard and select **Sign in**. Sign in to ClawCall and approve `calls:read` and `calls:write` over OAuth 2.1 with PKCE. The plugin page shows **Connected** when ready.

Test safely without placing a call:

> Check my ClawCall plan and remaining trial calls without placing a call.

## Available MCP tools

| Tool | Purpose |
| --- | --- |
| `get_calling_guide` | Read current structured call fields and examples |
| `get_balance` | Check plan and remaining free trial allowance |
| `place_call` | Start a real US or Canadian phone call |
| `track_call` | Follow live call events and answer mid-call agent delegation questions |
| `reply_on_call` | Answer a live webhook delegation question |
| `get_call` | Read call lifecycle, phone-network outcome, and recent transcript tail |
| `get_call_transcript` | Read captured turn-by-turn transcript evidence |
| `list_calls` | List recent outbound and inbound calls |
| `get_recording` | Get a temporary recording URL when available |
| `hangup_call` | End a queued or live call |
| `get_call_settings` / `update_call_settings` | Read or update voice, greeting, and inbound answering settings (the Personal plan, or Unlimited Reserve Plus on an older account) |
| `connect_webhook` | Connect an agent webhook URL for call events |

## Pricing, limits, and third-party disclosure

- **Free trial:** 14 days, 30 calls or 60 minutes, whichever comes first, counting calls you make and calls you get. Sign-up asks for a card, and some people can skip that step. With a card on file, the plan starts and charges $18.99 when the trial ends, which is sooner if it's used up.
- **Personal plan:** $18.99/mo for unlimited calls, your own number, and an assistant that answers it. Accounts opened on an earlier plan keep it and its price.
- **Limits:** US and Canadian +1 phone numbers only. 42 spoken languages. One outbound call at a time per account. Fair use applies; no bulk or automated outreach. No SMS.
- **Privacy and retention:** Authorizing this plugin sends destination numbers, call instructions, and call settings over HTTPS to `https://api.clawcall.dev/mcp`. The plugin writes no transcripts, recordings, or phone logs to local disk. On ClawCall's servers, recordings are deleted 10 minutes after a call ends and transcripts are deleted after 7 days. ClawCall makes no HIPAA, PCI, or SOC 2 compliance claims and states it is an AI when asked on a call.

## Sign out and revoke

Use **Sign out** on the ClawCall plugin page in OpenClaw, or disconnect in ClawCall Dashboard -> Settings -> Connected AI assistants -> Disconnect to revoke the OAuth token family immediately.

## Links

- Setup guide: https://clawcall.dev/guides/openclaw-mcp
- Pricing: https://clawcall.dev/pricing
- Product facts: https://clawcall.dev/facts
- Privacy policy: https://clawcall.dev/privacy
- Terms of service: https://clawcall.dev/terms
- Support: support@clawcall.dev
