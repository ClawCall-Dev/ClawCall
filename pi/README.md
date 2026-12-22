# ClawCall extension for Pi

Gives the [Pi coding agent](https://pi.dev) real US +1 phone calling through ClawCall's hosted OAuth 2.1 MCP server (`https://api.clawcall.dev/mcp`). No Twilio, Bland, or Vapi account or API key is required.

## What it adds

- **Hosted OAuth MCP server (`clawcall`).** Automatically registers `https://api.clawcall.dev/mcp` (`protocol: "2026-07-28"`) using Pi's native `pi.registerMcpServer()`.
- **Local phone guard and confirmation gate.** Intercepts `mcp__clawcall__place_call`, `mcp__clawcall__hangup_call`, `mcp__clawcall__update_call_settings`, and `mcp__clawcall__connect_webhook` via `tool_call`. Blocks non-US numbers (including Canadian and Caribbean +1 area codes), emergency/N11 codes, and 900/976 premium-rate numbers before any network request, and asks for user confirmation in interactive sessions.
- **Slash command (`/clawcall`).** Prints OAuth sign-in instructions and a safe balance-check prompt.
- **Bundled calling skill (`skills/clawcall/SKILL.md`).** Guides Pi on call preparation, live loop-in, and transcript verification.

## Install

From npm (once published, listed on `https://pi.dev/packages`):

```bash
pi install npm:@clawcall/pi
```

Or directly from GitHub:

```bash
pi install https://github.com/ClawCall-Dev/ClawCall
```

Then sign in once with OAuth:

```bash
pi mcp login clawcall
```

Inside a Pi session, you can also run `/mcp login clawcall` or `/clawcall`.

Test safely without placing a call:

> Check my ClawCall plan and remaining free trial calls without placing a call.

## Pricing, limits, and third-party disclosure

- **Free trial:** 14 days, 30 calls or 60 minutes, whichever comes first, counting calls you make and calls you get. Sign-up asks for a card, and some people can skip that step. With a card on file, the plan starts and charges $18.99 when the trial ends, which is sooner if it's used up.
- **Personal plan:** $18.99/mo for unlimited calls, your own number, and an assistant that answers it. Accounts opened on an earlier plan keep it and its price.
- **Limits:** US +1 numbers only, 42 spoken languages, one outbound call at a time per account, fair use applies, no SMS.
- **Privacy:** Authorizing `clawcall` sends destination numbers, call instructions, and settings to `https://api.clawcall.dev/mcp`. The extension stores no transcripts or recordings on disk. Recordings delete after 10 minutes and transcripts delete after 7 days on ClawCall's servers.

For persistent, crash-resilient agents built on `@earendil-works/pi-durable`, see [`@clawcall/pi-durable`](../pi-durable).
