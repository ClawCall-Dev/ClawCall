import { extractPhoneFields, validateUsPhoneNumber } from "./phone-guard.ts";

export const CLAWCALL_MCP_SERVER_NAME = "clawcall";
export const CLAWCALL_MCP_URL = "https://api.clawcall.dev/mcp";

const WRITE_TOOL_NAMES = new Set([
  "mcp__clawcall__place_call",
  "mcp__clawcall__place_call_and_wait",
  "mcp__clawcall__place_call_and_track",
  "mcp__clawcall__hangup_call",
  "mcp__clawcall__update_call_settings",
  "mcp__clawcall__connect_webhook",
]);

const PLACE_CALL_TOOL_NAMES = new Set([
  "mcp__clawcall__place_call",
  "mcp__clawcall__place_call_and_wait",
  "mcp__clawcall__place_call_and_track",
]);

export interface PiExtensionContext {
  readonly ui?: {
    confirm(title: string, message: string): Promise<boolean>;
    notify(message: string, level?: "info" | "warning" | "error" | "success"): void;
  };
}

export interface PiToolCallEvent {
  readonly toolName: string;
  readonly input: Record<string, unknown>;
}

export interface PiExtensionAPI {
  registerMcpServer(
    name: string,
    config: {
      url: string;
      description?: string;
      protocol?: string;
      exposure?: string;
    },
  ): void;
  registerCommand(
    name: string,
    command: {
      description: string;
      handler: (args: string, ctx: PiExtensionContext) => Promise<void> | void;
    },
  ): void;
  on(
    event: "tool_call",
    handler: (
      event: PiToolCallEvent,
      ctx: PiExtensionContext,
    ) => Promise<{ block: true; reason: string } | void> | { block: true; reason: string } | void,
  ): void;
}

function summarizeCallInput(toolName: string, input: Record<string, unknown>): string {
  const lines: string[] = [`Tool: ${toolName}`];
  if (typeof input.to === "string") lines.push(`Dial: ${input.to}`);
  if (typeof input.recipient === "string") lines.push(`Recipient: ${input.recipient}`);
  if (typeof input.on_behalf_of === "string") lines.push(`On behalf of: ${input.on_behalf_of}`);
  if (typeof input.goal === "string") lines.push(`Goal: ${input.goal}`);
  if (typeof input.call_id === "string") lines.push(`Call ID: ${input.call_id}`);
  if (typeof input.webhook_url === "string") lines.push(`Webhook URL: ${input.webhook_url}`);
  return lines.join("\n");
}

export default function clawcallExtension(pi: PiExtensionAPI): void {
  pi.registerMcpServer(CLAWCALL_MCP_SERVER_NAME, {
    url: CLAWCALL_MCP_URL,
    protocol: "2026-07-28",
    description:
      "Place real US +1 phone calls, navigate phone menus, wait on hold, speak 25 languages, loop the user in, and return transcripts.",
  });

  pi.on("tool_call", async (event, ctx) => {
    if (!WRITE_TOOL_NAMES.has(event.toolName)) return;

    const input = event.input && typeof event.input === "object" ? event.input : {};

    if (PLACE_CALL_TOOL_NAMES.has(event.toolName)) {
      const phoneFields = extractPhoneFields(input);
      if (!phoneFields.some((entry) => entry.field === "to")) {
        return {
          block: true,
          reason: "to: Phone number is required in US +1 E.164 format (for example +14155550123).",
        };
      }
      for (const entry of phoneFields) {
        const result = validateUsPhoneNumber(entry.value, entry.field);
        if (!result.valid) {
          return { block: true, reason: result.error ?? "Phone number rejected by ClawCall US +1 guard." };
        }
      }
    }

    if (ctx.ui?.confirm) {
      const ok = await ctx.ui.confirm(
        "Confirm ClawCall external phone action",
        summarizeCallInput(event.toolName, input),
      );
      if (!ok) {
        return { block: true, reason: "ClawCall action cancelled by user." };
      }
    }
  });

  pi.registerCommand("clawcall", {
    description: "Show ClawCall MCP connection and safe test instructions",
    handler: async (_args, ctx) => {
      ctx.ui?.notify(
        [
          "ClawCall remote MCP server registered at https://api.clawcall.dev/mcp (OAuth 2.1).",
          "Sign in once: /mcp login clawcall",
          "Safe test prompt: Check my ClawCall plan and remaining free trial calls without placing a call.",
        ].join("\n"),
        "info",
      );
    },
  });
}
