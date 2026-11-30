import test from "node:test";
import assert from "node:assert/strict";

import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { createModels, fauxAssistantMessage, fauxProvider, fauxToolCall } from "@earendil-works/pi-ai";
import { Harness, MemoryStorage, ToolTask } from "@earendil-works/pi-durable";

import {
  ClawCallCallSignal,
  activateClawCallAgent,
  compileAllowlist,
  createClawCallExtension,
  validateCallDestinationArgs,
} from "../dist/index.js";

function makeJsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

test("activateClawCallAgent installs crash-safe replay policies into a real pi-durable Registry", () => {
  const { registry, extension, signal } = activateClawCallAgent({
    apiKey: "clawcall_sk_test",
  });

  assert.equal(signal, ClawCallCallSignal);
  assert.equal(registry.snapshot().extension("clawcall"), extension);

  const byName = new Map(extension.tools.map((tool) => [tool.name, tool]));
  for (const unsafeTool of [
    "clawcall_place_call",
    "clawcall_hangup_call",
    "clawcall_reply_on_call",
    "clawcall_update_call_settings",
  ]) {
    assert.equal(byName.get(unsafeTool)?.replay, "unsafe", `${unsafeTool} must be replay: unsafe`);
  }
  for (const safeTool of [
    "clawcall_get_balance",
    "clawcall_get_call",
    "clawcall_get_call_transcript",
    "clawcall_list_calls",
    "clawcall_get_call_settings",
    "clawcall_wait_for_call",
  ]) {
    assert.equal(byName.get(safeTool)?.replay, "safe", `${safeTool} must be replay: safe`);
  }
});

test("phone guard and fail-closed allowlist block unsafe numbers before any network call", async () => {
  let fetchCount = 0;
  const ext = createClawCallExtension({
    apiKey: "clawcall_sk_test",
    allowedNumbers: ["+14155550199"],
    fetch: async () => {
      fetchCount++;
      return makeJsonResponse({ call_id: "call_1" });
    },
  });

  const beforeTool = ext.hooks.find((h) => h.task === ToolTask.definition.name)?.handlers.beforeTool;
  assert.ok(beforeTool);

  const blockedForeign = await beforeTool(
    { name: "clawcall_place_call", arguments: { to: "+14165550199" } },
    {},
    BACKGROUND_CONTEXT,
  );
  assert.match(blockedForeign?.block ?? "", /outside the US/);

  const blockedEmergency = await beforeTool(
    { name: "clawcall_place_call", arguments: { to: "911" } },
    {},
    BACKGROUND_CONTEXT,
  );
  assert.match(blockedEmergency?.block ?? "", /Emergency/);

  const blockedNotAllowed = await beforeTool(
    { name: "clawcall_place_call", arguments: { to: "+12125550199" } },
    {},
    BACKGROUND_CONTEXT,
  );
  assert.match(blockedNotAllowed?.block ?? "", /not in allowedNumbers/);

  const allowed = await beforeTool(
    { name: "clawcall_place_call", arguments: { to: "+14155550199" } },
    {},
    BACKGROUND_CONTEXT,
  );
  assert.equal(allowed, undefined);
  assert.equal(fetchCount, 0);

  const badAllowlist = compileAllowlist(["+14155550199", "+442079460958"]);
  assert.match(
    validateCallDestinationArgs({ to: "+14155550199" }, badAllowlist) ?? "",
    /fail-closed/,
  );
});

test("clawcall_wait_for_call parks cleanly in poll mode, signal mode, and hangs up on cancel", async () => {
  const requests = [];
  let getCount = 0;

  const ext = createClawCallExtension({
    apiKey: "clawcall_sk_test",
    pollIntervalMs: 2500,
    maxWaitMs: 60_000,
    fetch: async (url, init) => {
      requests.push({ method: init?.method, url: String(url) });
      if (String(url).endsWith("/call/call_abc123") && init?.method === "GET") {
        getCount++;
        if (getCount <= 2) {
          return makeJsonResponse({ call_id: "call_abc123", lifecycle: "in_progress" });
        }
        return makeJsonResponse({
          call_id: "call_abc123",
          lifecycle: "finalized",
          outcome: "completed",
          transcript: [{ speaker: "recipient", text: "Your prescription is ready." }],
        });
      }
      if (String(url).endsWith("/call/call_abc123/hangup") && init?.method === "POST") {
        return makeJsonResponse({ ok: true });
      }
      return makeJsonResponse({ error: "unexpected" }, 500);
    },
  });

  const waitTool = ext.tools.find((t) => t.name === "clawcall_wait_for_call");
  assert.ok(waitTool);

  const recordedDetails = [];
  const pollPark = await waitTool.execute(
    { call_id: "call_abc123" },
    {
      now: () => 1_000_000,
      wake: undefined,
      checkpoint: undefined,
      details: async (val) => recordedDetails.push(val),
      readSignal: async () => undefined,
    },
    BACKGROUND_CONTEXT,
  );

  assert.equal(pollPark.kind, "sleep");
  assert.equal(pollPark.until, 1_002_500);
  assert.equal(pollPark.signals, undefined);
  assert.equal(pollPark.checkpoint.polls, 1);

  const signalPark = await waitTool.execute(
    { call_id: "call_abc123", use_signal: true },
    {
      now: () => 1_000_000,
      wake: undefined,
      checkpoint: undefined,
      details: async (val) => recordedDetails.push(val),
      readSignal: async () => undefined,
    },
    BACKGROUND_CONTEXT,
  );

  assert.equal(signalPark.kind, "sleep");
  assert.equal(signalPark.until, 1_060_000);
  assert.deepEqual(signalPark.signals, [ClawCallCallSignal.key("call_abc123")]);

  const resumedFinal = await waitTool.execute(
    { call_id: "call_abc123" },
    {
      now: () => 1_002_500,
      wake: { reason: "time" },
      checkpoint: pollPark.checkpoint,
      details: async (val) => recordedDetails.push(val),
      readSignal: async () => undefined,
    },
    BACKGROUND_CONTEXT,
  );

  assert.equal(resumedFinal.kind, undefined);
  assert.equal(resumedFinal.isError, false);
  assert.equal(resumedFinal.details.outcome, "completed");

  const signalWake = await waitTool.execute(
    { call_id: "call_abc123", use_signal: true },
    {
      now: () => 1_003_000,
      wake: { reason: "signal", signal: ClawCallCallSignal.name, key: "call_abc123" },
      checkpoint: signalPark.checkpoint,
      details: async () => {},
      readSignal: async () => ({
        kind: "value",
        value: { event: "call.delegation", call_id: "call_abc123", question: "Confirm date of birth?" },
      }),
    },
    BACKGROUND_CONTEXT,
  );
  assert.equal(signalWake.details.event, "call.delegation");

  await waitTool.cancel(
    { call_id: "call_abc123" },
    { checkpoint: pollPark.checkpoint },
    BACKGROUND_CONTEXT,
  );
  assert.ok(requests.some((r) => r.method === "POST" && r.url.endsWith("/call/call_abc123/hangup")));
});

test("activated extension opens cleanly on a real pi-durable Harness and MemoryStorage", async () => {
  const { registry, extension } = activateClawCallAgent({
    apiKey: "clawcall_sk_test",
  });

  const storage = new MemoryStorage();
  const models = createModels();
  const harness = await Harness.open(storage, { models, registry }, BACKGROUND_CONTEXT);
  try {
    const conv = await harness.root(BACKGROUND_CONTEXT, {
      agent: { extensions: [extension] },
    });
    assert.ok(conv.id);
    const resolvedAgent = await conv.agent(BACKGROUND_CONTEXT);
    assert.equal(resolvedAgent.extensions.length, 1);
    assert.equal(resolvedAgent.tools.length, 10);
    assert.equal(resolvedAgent.sections.some((s) => s.key === "clawcall"), true);
  } finally {
    await harness.close(BACKGROUND_CONTEXT);
  }
});

test("end-to-end durable Harness parks clawcall_wait_for_call and wakes on ClawCallCallSignal", async () => {
  const { registry, extension, signal } = activateClawCallAgent({
    apiKey: "clawcall_sk_test",
    allowedNumbers: ["+14155550199"],
    waitMode: "signal",
    maxWaitMs: 60_000,
    fetch: async (url, init) => {
      if (String(url).endsWith("/call") && init?.method === "POST") {
        return makeJsonResponse({ call_id: "call_live_1", lifecycle: "queued" });
      }
      if (String(url).endsWith("/call/call_live_1") && init?.method === "GET") {
        return makeJsonResponse({ call_id: "call_live_1", lifecycle: "in_progress" });
      }
      return makeJsonResponse({ error: "unexpected" }, 500);
    },
  });

  const faux = fauxProvider();
  const model = faux.getModel();
  const models = createModels();
  models.setProvider(faux.provider);

  faux.setResponses([
    fauxAssistantMessage(
      fauxToolCall("clawcall_place_call", {
        to: "+14155550199",
        recipient: "Corner Pharmacy",
        on_behalf_of: "Nikit",
        goal: "Check if prescription is ready",
        authority: { allow: ["ask status"] },
      }),
      { stopReason: "toolUse" },
    ),
    fauxAssistantMessage(
      fauxToolCall("clawcall_wait_for_call", { call_id: "call_live_1" }),
      { stopReason: "toolUse" },
    ),
    fauxAssistantMessage("Your prescription is ready for pickup."),
  ]);

  const storage = new MemoryStorage();
  const harness = await Harness.open(storage, { models, registry }, BACKGROUND_CONTEXT);
  try {
    const conv = await harness.root(BACKGROUND_CONTEXT, {
      agent: {
        model: { provider: model.provider, modelId: model.id },
        extensions: [extension],
      },
    });

    const submission = await conv.submit(
      { type: "input", content: "Call Corner Pharmacy and check my prescription." },
      BACKGROUND_CONTEXT,
    );

    let sleepingToolTask;
    for (let i = 0; i < 100; i++) {
      const inspection = await harness.inspect(BACKGROUND_CONTEXT);
      sleepingToolTask = inspection.tasks.find(
        (t) => t.record.kind === ToolTask.definition.name && t.state.kind === "sleeping",
      );
      if (sleepingToolTask) break;
      await new Promise((r) => setTimeout(r, 10));
    }

    assert.ok(sleepingToolTask, "expected clawcall_wait_for_call to park in sleeping state");

    const delivered = await harness.signal(
      sleepingToolTask.record.id,
      signal,
      "call_live_1",
      {
        event: "call.completed",
        call_id: "call_live_1",
        lifecycle: "finalized",
        outcome: "completed",
        transcript: [{ speaker: "recipient", text: "Yes, ready for pickup." }],
      },
      BACKGROUND_CONTEXT,
    );
    assert.equal(delivered, "delivered");

    const settled = await submission.wait(BACKGROUND_CONTEXT);
    assert.equal(settled.status, "done");
    assert.equal(faux.state.callCount, 3);
  } finally {
    await harness.close(BACKGROUND_CONTEXT);
  }
});
