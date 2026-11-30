import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import clawcallExtension, { CLAWCALL_MCP_SERVER_NAME, CLAWCALL_MCP_URL } from "../extensions/clawcall.ts";
import { validateUsPhoneNumber } from "../extensions/phone-guard.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function createMockPi() {
  const mcpServers = new Map();
  const commands = new Map();
  const handlers = new Map();
  return {
    mcpServers,
    commands,
    handlers,
    pi: {
      registerMcpServer(name, config) {
        mcpServers.set(name, config);
      },
      registerCommand(name, command) {
        commands.set(name, command);
      },
      on(event, handler) {
        handlers.set(event, handler);
      },
    },
  };
}

test("package.json declares pi-package gallery metadata and extension paths", () => {
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  assert.ok(pkg.keywords.includes("pi-package"));
  assert.deepEqual(pkg.pi.extensions, ["./extensions/clawcall.ts"]);
  assert.deepEqual(pkg.pi.skills, ["./skills"]);
  assert.equal(pkg.dependencies, undefined);
});

test("phone guard accepts valid US +1 numbers and blocks non-US, emergency, N11, and premium-rate numbers", () => {
  assert.equal(validateUsPhoneNumber("+1 (415) 555-0199").normalized, "+14155550199");
  assert.equal(validateUsPhoneNumber("911").code, "emergency_number_blocked");
  assert.equal(validateUsPhoneNumber("+1911").code, "emergency_number_blocked");
  assert.equal(validateUsPhoneNumber("+14165550199").code, "unsupported_destination");
  assert.equal(validateUsPhoneNumber("+442079460958").code, "unsupported_destination");
  assert.equal(validateUsPhoneNumber("+19005550199").code, "premium_rate_blocked");
});

test("extension registers ClawCall OAuth MCP server and /clawcall command", async () => {
  const { pi, mcpServers, commands } = createMockPi();
  clawcallExtension(pi);

  assert.equal(mcpServers.get(CLAWCALL_MCP_SERVER_NAME)?.url, CLAWCALL_MCP_URL);
  assert.equal(mcpServers.get(CLAWCALL_MCP_SERVER_NAME)?.protocol, "2026-07-28");
  assert.ok(commands.has("clawcall"));

  const notices = [];
  await commands.get("clawcall").handler("", {
    ui: {
      confirm: async () => true,
      notify: (msg, level) => notices.push({ msg, level }),
    },
  });
  assert.equal(notices.length, 1);
  assert.match(notices[0].msg, /\/mcp login clawcall/);
});

test("tool_call guard blocks invalid numbers before prompting and enforces user confirmation", async () => {
  const { pi, handlers } = createMockPi();
  clawcallExtension(pi);
  const onToolCall = handlers.get("tool_call");

  let confirmCalls = 0;
  const blockedNonUs = await onToolCall(
    { toolName: "mcp__clawcall__place_call", input: { to: "+14165550199", goal: "Test" } },
    { ui: { confirm: async () => { confirmCalls++; return true; }, notify() {} } },
  );
  assert.equal(blockedNonUs?.block, true);
  assert.equal(confirmCalls, 0);

  const blockedHandoff = await onToolCall(
    {
      toolName: "mcp__clawcall__place_call",
      input: { to: "+14155550199", handoff: { contacts: [{ name: "Ops", number: "911" }] } },
    },
    { ui: { confirm: async () => true, notify() {} } },
  );
  assert.equal(blockedHandoff?.block, true);

  const declined = await onToolCall(
    { toolName: "mcp__clawcall__place_call", input: { to: "+14155550199", goal: "Confirm appt" } },
    { ui: { confirm: async () => false, notify() {} } },
  );
  assert.equal(declined?.block, true);

  const approved = await onToolCall(
    { toolName: "mcp__clawcall__place_call", input: { to: "+14155550199", goal: "Confirm appt" } },
    { ui: { confirm: async () => true, notify() {} } },
  );
  assert.equal(approved, undefined);

  const readTool = await onToolCall(
    { toolName: "mcp__clawcall__get_balance", input: {} },
    { ui: { confirm: async () => { throw new Error("read tool must not prompt"); }, notify() {} } },
  );
  assert.equal(readTool, undefined);
});
