# ClawCall extension for Pi Durable (persistent agents)

Gives always-on, crash-resilient agents built on [`@earendil-works/pi-durable`](https://github.com/earendil-works/pi/tree/main/packages/durable) real US +1 phone calling without a Twilio, Bland, or Vapi account.

Built on the standard Fetch API with zero Node-only runtime dependencies, so the same extension runs in Node 22+, Bun, and Cloudflare Workers / Durable Objects.

## Designed for durable execution

- **No double-dialing on crash.** `clawcall_place_call`, `clawcall_hangup_call`, `clawcall_reply_on_call`, and `clawcall_update_call_settings` declare `replay: "unsafe"`. If the process dies or a Durable Object evicts mid-request, Pi Durable reports `interrupted` instead of silently redialing, and the injected system prompt section directs the agent to inspect `clawcall_list_calls` before retrying.
- **Safe read replays.** `clawcall_get_balance`, `clawcall_get_call`, `clawcall_get_call_transcript`, `clawcall_list_calls`, `clawcall_get_call_settings`, and `clawcall_wait_for_call` declare `replay: "safe"`.
- **Suspendable call waits (`ToolPark`).** `clawcall_wait_for_call` checks `GET /call/:id` and parks with `{ kind: "sleep", until, checkpoint }` (in default `"poll"` mode) or `{ kind: "sleep", until: startedAt + maxWaitMs, signals: [ClawCallCallSignal.key(callId)], checkpoint }` (in `"signal"` mode for webhook-driven hosts). The invocation goes idle, Durable Objects can hibernate, and the durable timer or `ClawCallCallSignal` wakes the tool to finish.
- **Idempotent abort cleanup.** If a persistent conversation is aborted while `clawcall_wait_for_call` is parked, `cancel()` hangs up the active call (`hangupOnCancel: true` by default).
- **Fail-closed destination guard.** `beforeTool` on `ToolTask` validates US +1 NANP numbers, blocks non-US regions (Canada/Caribbean), emergency/N11 codes, and 900/976 premium-rate numbers, and enforces an optional `allowedNumbers` list (failing closed if any configured allowlist entry is invalid).

## Quick start

```ts
import { Harness } from "@earendil-works/pi-durable";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { activateClawCallAgent } from "@clawcall/pi-durable";

const { registry, extension, signal } = activateClawCallAgent({
  apiKey: process.env.CLAWCALL_API_KEY,
  allowedNumbers: ["+14155550199"],
});

const storage = openNodeSqliteStorage("./agent.sqlite");
const harness = await Harness.open(storage, { models, registry }, ctx);
const conversation = await harness.root(ctx, {
  agent: { model, extensions: [extension] },
});
```

If your host bridges ClawCall webhooks into Pi Durable, set `waitMode: "signal"` on `activateClawCallAgent` and deliver events via `harness.signal(taskId, signal, callId, event, ctx)`.

## Pricing, limits, and third-party disclosure

- **Free trial:** 14 days, 30 calls or 60 minutes, whichever comes first, counting calls you make and calls you get. Sign-up asks for a card, and some people can skip that step. With a card on file, the plan starts and charges $18.99 when the trial ends, which is sooner if it's used up.
- **Personal plan:** $18.99/mo for unlimited calls, your own number, and an assistant that answers it. Accounts opened on an earlier plan keep it and its price.
- **Limits:** US +1 numbers only, 42 spoken languages, one outbound call at a time per account, fair use applies, no SMS.
- **Privacy:** Sends destination numbers, call instructions, and settings over HTTPS to `https://api.clawcall.dev` (`redirect: "error"`). Recordings delete after 10 minutes and transcripts after 7 days on ClawCall's servers.
