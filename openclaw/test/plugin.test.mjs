import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("openclaw.plugin.json declares valid voice MCP plugin metadata", () => {
  const manifest = JSON.parse(readFileSync(join(root, "openclaw.plugin.json"), "utf8"));

  assert.equal(manifest.id, "clawcall");
  assert.equal(manifest.name, "ClawCall");
  assert.deepEqual(manifest.categories, ["voice"]);
  assert.equal(manifest.activation?.onStartup, false);
  assert.deepEqual(manifest.mcpServers?.clawcall, {
    url: "https://api.clawcall.dev/mcp",
    transport: "streamable-http",
    auth: "oauth",
    description: "ClawCall hosted remote MCP server for real US +1 phone calls using OAuth 2.1 with PKCE.",
  });
  assert.ok(Array.isArray(manifest.recommendedPrompts));
  assert.ok(manifest.recommendedPrompts.length >= 1 && manifest.recommendedPrompts.length <= 3);
  assert.deepEqual(manifest.skills, ["./skills/clawcall"]);
  assert.equal(manifest.configSchema?.type, "object");
  assert.equal(manifest.configSchema?.additionalProperties, false);
});

test("package.json satisfies ClawHub external code-plugin contract", () => {
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));

  assert.equal(pkg.name, "@clawcall-dev/clawcall");
  assert.equal(pkg.type, "module");
  assert.deepEqual(pkg.openclaw?.extensions, ["./index.js"]);
  assert.ok(pkg.openclaw?.compat?.pluginApi);
  assert.ok(pkg.openclaw?.build?.openclawVersion);

  for (const rel of pkg.files) {
    assert.ok(existsSync(join(root, rel)), `Declared packaged file missing: ${rel}`);
  }
});

test("bundled icon is a valid PNG under ClawHub's 512 KiB limit", () => {
  const iconPath = join(root, "assets", "icon.png");
  const bytes = readFileSync(iconPath);
  const stat = statSync(iconPath);

  assert.ok(stat.size > 0 && stat.size <= 512 * 1024);
  assert.deepEqual([...bytes.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
});

test("bundled skill has frontmatter and references remote MCP without shell instructions", () => {
  const skill = readFileSync(join(root, "skills", "clawcall", "SKILL.md"), "utf8");

  assert.match(skill, /^---\n[\s\S]*name:\s*clawcall[\s\S]*\n---/);
  assert.match(skill, /https:\/\/api\.clawcall\.dev\/mcp/);
  assert.doesNotMatch(skill, /\bcurl\b/);
});
