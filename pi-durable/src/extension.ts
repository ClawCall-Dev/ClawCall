import type { JsonValue } from "@earendil-works/chord/json";
import {
  createRegistry,
  defineExtension,
  defineSignal,
  defineTool,
  hook,
  section,
  ToolTask,
  type Extension,
  type Registry,
  type ToolExecutionResult,
  type ToolPark,
} from "@earendil-works/pi-durable";
import { arr, bool, int, obj, opt, str, unknown, type Static } from "@earendil-works/pi-schema";

import { ClawCallClient, type ClawCallClientConfig } from "./client.js";
import { compileAllowlist, validateCallDestinationArgs } from "./phone-guard.js";

const ClawCallWebhookEventSchema = obj(
  {
    event: str(),
    call_id: str(),
    lifecycle: opt(str()),
    outcome: opt(str()),
    transcript: opt(unknown()),
    question: opt(str()),
  },
  { open: true },
);

export type ClawCallWebhookEvent = Static<typeof ClawCallWebhookEventSchema>;

/**
 * Durable signal token that wakes a parked `clawcall_wait_for_call` tool
 * when a host delivers a ClawCall webhook event for `call_id` (requires `waitMode: "signal"` or `use_signal: true`).
 */
export const ClawCallCallSignal = defineSignal({
  name: "clawcall.call.event",
  version: 1,
  schema: ClawCallWebhookEventSchema,
});

export interface ClawCallExtensionOptions extends ClawCallClientConfig {
  /** Extension name registered in the Pi Durable registry. Defaults to `"clawcall"`. */
  readonly name?: string;
  /** Optional US +1 number allowlist for unattended persistent agents. Fails closed on invalid entries. */
  readonly allowedNumbers?: readonly string[];
  /**
   * Default wait strategy for `clawcall_wait_for_call`:
   * - `"poll"` (default): parks on short durable `until` timers (`pollIntervalMs`) without expiring a signal key.
   * - `"signal"`: parks once for the full `maxWaitMs` deadline waiting on `ClawCallCallSignal.key(callId)`.
   */
  readonly waitMode?: "poll" | "signal";
  /** Poll interval in milliseconds while `clawcall_wait_for_call` is parked in `"poll"` mode. Defaults to `3000`. */
  readonly pollIntervalMs?: number;
  /** Maximum wait duration in milliseconds for `clawcall_wait_for_call`. Defaults to `600000` (10 min). */
  readonly maxWaitMs?: number;
  /** Hang up the remote call if a parked `clawcall_wait_for_call` is aborted. Defaults to `true`. */
  readonly hangupOnCancel?: boolean;
  /** Optional policy gate called before any ClawCall write tool runs. Return `{ block: reason }` to refuse. */
  readonly authorizeWrite?: (input: {
    readonly toolName: string;
    readonly arguments: Readonly<Record<string, unknown>>;
  }) => Promise<{ readonly block: string } | undefined> | { readonly block: string } | undefined;
}

type WaitCheckpoint = {
  readonly callId: string;
  readonly startedAt: number;
  readonly polls: number;
};

const TERMINAL_LIFECYCLES = new Set([
  "finalized",
  "completed",
  "failed",
  "canceled",
  "cancelled",
  "ended",
]);

const WRITE_TOOL_NAMES = new Set([
  "clawcall_place_call",
  "clawcall_hangup_call",
  "clawcall_update_call_settings",
  "clawcall_reply_on_call",
]);

function isCallTerminal(payload: JsonValue): boolean {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return false;
  const record = payload as Record<string, unknown>;
  const lifecycle = typeof record.lifecycle === "string" ? record.lifecycle.toLowerCase() : "";
  const status = typeof record.status === "string" ? record.status.toLowerCase() : "";
  return TERMINAL_LIFECYCLES.has(lifecycle) || TERMINAL_LIFECYCLES.has(status);
}

function asTextResult(data: JsonValue, isError = false): ToolExecutionResult {
  return {
    output: [{ type: "text", text: JSON.stringify(data, null, 2) }],
    isError,
    details: data,
  };
}

export function createClawCallExtension(options: ClawCallExtensionOptions): Extension {
  const extensionName = options.name ?? "clawcall";
  const client = new ClawCallClient(options);
  const allowlist = compileAllowlist(options.allowedNumbers);
  const defaultWaitMode = options.waitMode ?? "poll";
  const pollIntervalMs = Math.max(500, options.pollIntervalMs ?? 3_000);
  const maxWaitMs = Math.max(5_000, options.maxWaitMs ?? 600_000);
  const hangupOnCancel = options.hangupOnCancel ?? true;

  const getBalance = defineTool({
    name: "clawcall_get_balance",
    description: "Check the ClawCall plan and remaining free trial allowance without placing a call.",
    parameters: obj({}),
    replay: "safe",
    async execute(_args, _api, context) {
      const data = await client.getBalance(context.abortSignal);
      return asTextResult(data);
    },
  });

  const placeCall = defineTool({
    name: "clawcall_place_call",
    description:
      "Start one real outbound US +1 phone call via ClawCall and return immediately with call_id. Not replay-safe: never auto-retried after a crash so a person is never double-dialed.",
    parameters: obj({
      to: str({ description: "US +1 E.164 destination phone number, e.g. +14155550123." }),
      recipient: str({ description: "Who you are calling, e.g. Dr. Rivera Office." }),
      on_behalf_of: str({ description: "Name of the person the call is placed for." }),
      goal: str({ description: "Clear objective for the voice agent." }),
      authority: obj({
        allow: arr(str(), { description: "Explicit actions the voice agent is authorized to take." }),
      }),
      facts: opt(arr(str(), { description: "Relevant facts the voice agent may share if asked." })),
      questions: opt(arr(str(), { description: "Specific questions to ask on the call." })),
      language: opt(str({ description: "Spoken language code among ClawCall's 25 supported languages." })),
      voice: opt(str({ description: "ClawCall voice name (eric, jessica, sarah, chris)." })),
      from: opt(str({ description: "Optional reserved US +1 caller ID on Unlimited Reserve / Plus." })),
      voicemail: opt(str({ description: "Optional voicemail message to leave if unanswered." })),
      delegation: opt(bool({ description: "Enable live mid-call delegation questions back to the agent." })),
    }),
    replay: "unsafe",
    async execute(args, _api, context) {
      const violation = validateCallDestinationArgs(args as unknown as Record<string, unknown>, allowlist);
      if (violation) {
        return asTextResult({ error: violation }, true);
      }
      const data = await client.placeCall(args as unknown as Record<string, unknown>, context.abortSignal);
      return asTextResult(data);
    },
  });

  const getCall = defineTool({
    name: "clawcall_get_call",
    description: "Read a ClawCall call's lifecycle, phone-network outcome, and bounded transcript.",
    parameters: obj({
      call_id: str({ description: "The call_id returned by clawcall_place_call." }),
    }),
    replay: "safe",
    async execute(args, _api, context) {
      const data = await client.getCall(args.call_id, context.abortSignal);
      return asTextResult(data);
    },
  });

  const getCallTranscript = defineTool({
    name: "clawcall_get_call_transcript",
    description: "Read the captured transcript evidence for a ClawCall call.",
    parameters: obj({
      call_id: str({ description: "The call_id returned by clawcall_place_call." }),
    }),
    replay: "safe",
    async execute(args, _api, context) {
      const data = await client.getCall(args.call_id, context.abortSignal);
      if (data && typeof data === "object" && !Array.isArray(data)) {
        const record = data as Record<string, JsonValue>;
        return asTextResult({
          call_id: args.call_id,
          lifecycle: record.lifecycle ?? record.status ?? null,
          outcome: record.outcome ?? null,
          transcript: record.transcript ?? null,
        });
      }
      return asTextResult(data);
    },
  });

  const waitForCall = defineTool<
    typeof waitForCallParams,
    JsonValue,
    WaitCheckpoint
  >({
    name: "clawcall_wait_for_call",
    description:
      "Durably wait for an active ClawCall phone call to finish without holding an invocation. Parks between polls or on ClawCallCallSignal so persistent agents can hibernate or restart safely.",
    parameters: waitForCallParams,
    replay: "safe",
    async execute(args, api, context): Promise<ToolExecutionResult<JsonValue> | ToolPark<WaitCheckpoint>> {
      const startedAt = api.checkpoint?.startedAt ?? api.now();
      const polls = (api.checkpoint?.polls ?? 0) + 1;
      const limitMs = Math.min(maxWaitMs, Math.max(5_000, args.max_wait_ms ?? maxWaitMs));
      const useSignal = args.use_signal ?? defaultWaitMode === "signal";

      if (api.wake?.reason === "signal") {
        const signalState = await api.readSignal(ClawCallCallSignal, args.call_id, context);
        if (signalState?.kind === "value") {
          const payload = signalState.value;
          if (payload.event === "call.delegation" || isCallTerminal(payload as unknown as JsonValue)) {
            return asTextResult(payload as unknown as JsonValue);
          }
        }
      }

      const data = await client.getCall(args.call_id, context.abortSignal);
      await api.details(data, context);

      if (isCallTerminal(data)) {
        return asTextResult(data);
      }

      const elapsed = api.now() - startedAt;
      if (elapsed >= limitMs || api.wake?.reason === "expired") {
        return asTextResult({
          call_id: args.call_id,
          timed_out: true,
          elapsed_ms: elapsed,
          polls,
          latest: data,
        });
      }

      const checkpoint: WaitCheckpoint = {
        callId: args.call_id,
        startedAt,
        polls,
      };

      if (useSignal) {
        return {
          kind: "sleep",
          until: startedAt + limitMs,
          signals: [ClawCallCallSignal.key(args.call_id)],
          checkpoint,
        };
      }

      const interval = Math.max(500, args.poll_interval_ms ?? pollIntervalMs);
      const until = Math.min(api.now() + interval, startedAt + limitMs);

      return {
        kind: "sleep",
        until,
        checkpoint,
      };
    },
    async cancel(args, api, context) {
      if (!hangupOnCancel) return;
      const callId = api.checkpoint?.callId ?? args.call_id;
      await client.hangupCall(callId, context.abortSignal);
    },
  });

  const hangupCall = defineTool({
    name: "clawcall_hangup_call",
    description: "Hang up or cancel a queued or live ClawCall phone call.",
    parameters: obj({
      call_id: str({ description: "The call_id of the call to hang up." }),
    }),
    replay: "unsafe",
    async execute(args, _api, context) {
      const data = await client.hangupCall(args.call_id, context.abortSignal);
      return asTextResult(data);
    },
  });

  const replyOnCall = defineTool({
    name: "clawcall_reply_on_call",
    description: "Answer a live mid-call delegation question from the ClawCall voice agent.",
    parameters: obj({
      call_id: str({ description: "Active call_id." }),
      reply: str({ description: "Answer or instruction for the live voice agent." }),
    }),
    replay: "unsafe",
    async execute(args, _api, context) {
      const data = await client.replyOnCall(args.call_id, { reply: args.reply }, context.abortSignal);
      return asTextResult(data);
    },
  });

  const listCalls = defineTool({
    name: "clawcall_list_calls",
    description: "List recent ClawCall outbound and inbound calls. Use after any crash before retrying a call.",
    parameters: obj({
      limit: opt(int({ minimum: 1, maximum: 100, description: "Max calls to return (1-100)." })),
    }),
    replay: "safe",
    async execute(args, _api, context) {
      const data = await client.listCalls(args.limit, context.abortSignal);
      return asTextResult(data);
    },
  });

  const getCallSettings = defineTool({
    name: "clawcall_get_call_settings",
    description: "Read ClawCall voice, greeting, and Reserve Plus inbound answering settings.",
    parameters: obj({}),
    replay: "safe",
    async execute(_args, _api, context) {
      const data = await client.getCallSettings(context.abortSignal);
      return asTextResult(data);
    },
  });

  const updateCallSettings = defineTool({
    name: "clawcall_update_call_settings",
    description: "Update ClawCall global or inbound call preferences.",
    parameters: obj({
      voice: opt(str({ description: "Voice name (eric, jessica, sarah, chris)." })),
      assistant_name: opt(str({ description: "Default assistant name." })),
      language: opt(str({ description: "Default language code." })),
    }),
    replay: "unsafe",
    async execute(args, _api, context) {
      const data = await client.updateCallSettings(args as unknown as Record<string, unknown>, context.abortSignal);
      return asTextResult(data);
    },
  });

  const guardHook = hook(ToolTask, {
    async beforeTool(call) {
      if (!WRITE_TOOL_NAMES.has(call.name)) return undefined;

      if (call.name === "clawcall_place_call") {
        const violation = validateCallDestinationArgs(call.arguments, allowlist);
        if (violation) {
          return { block: violation };
        }
      }

      if (options.authorizeWrite) {
        const decision = await options.authorizeWrite({
          toolName: call.name,
          arguments: call.arguments,
        });
        if (decision?.block) {
          return { block: decision.block };
        }
      }

      return undefined;
    },
  });

  const promptSection = section("clawcall", () =>
    [
      "ClawCall gives this persistent agent a real US +1 phone line (25 spoken languages, one outbound call at a time, no SMS, no non-US numbers).",
      "After calling clawcall_place_call, use clawcall_wait_for_call to park durably until the call completes instead of busy-polling.",
      "Crash recovery rule: clawcall_place_call is not replay-safe. If it returns an interrupted error after a restart, call clawcall_list_calls first to check whether the call already started before dialing again.",
      "Always verify whether the errand succeeded from captured transcript evidence, not from phone-network outcome alone.",
    ].join("\n"),
  );

  return defineExtension({
    name: extensionName,
    namespace: {
      name: extensionName,
      description: "ClawCall real US +1 phone calling for persistent Pi Durable agents.",
    },
    tools: [
      getBalance,
      placeCall,
      waitForCall,
      getCall,
      getCallTranscript,
      listCalls,
      hangupCall,
      replyOnCall,
      getCallSettings,
      updateCallSettings,
    ],
    sections: [promptSection],
    hooks: [guardHook],
  });
}

const waitForCallParams = obj({
  call_id: str({ description: "The call_id returned by clawcall_place_call." }),
  poll_interval_ms: opt(int({ minimum: 500, maximum: 60000, description: "Optional poll interval in ms (poll mode)." })),
  max_wait_ms: opt(int({ minimum: 5000, maximum: 1800000, description: "Optional maximum wait duration in ms." })),
  use_signal: opt(bool({ description: "Park on ClawCallCallSignal until max_wait_ms instead of polling." })),
});

export interface ActivateClawCallAgentOptions extends ClawCallExtensionOptions {
  /** Existing Pi Durable registry to install ClawCall into. A new registry is created if omitted. */
  readonly registry?: Registry;
}

export interface ActivatedClawCallAgent {
  readonly registry: Registry;
  readonly extension: Extension;
  readonly signal: typeof ClawCallCallSignal;
}

/**
 * Activate ClawCall on a Pi Durable persistent-agent registry in one call.
 */
export function activateClawCallAgent(options: ActivateClawCallAgentOptions): ActivatedClawCallAgent {
  const registry = options.registry ?? createRegistry();
  const extension = createClawCallExtension(options);
  registry.install(extension);
  return {
    registry,
    extension,
    signal: ClawCallCallSignal,
  };
}
