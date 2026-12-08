import assert from "node:assert/strict";
import test from "node:test";
import { mapToolAllowance } from "./map-permission.ts";

const options = [
  { optionId: "once", kind: "allow_once" },
  { optionId: "always", kind: "allow_always" },
  { optionId: "no", kind: "reject_once" },
];

test("this app's MCP tools are allowed without asking", () => {
  assert.equal(mapToolAllowance("mcp__fluffy-mind__add_topic", options), "always");
  assert.equal(mapToolAllowance("Tool: fluffy-mind/get_mind_map", options), "always");
  assert.equal(mapToolAllowance("mcp__fluffy-mind__add_topic", options.slice(0, 1)), "once");
});

test("anything else still asks the user", () => {
  assert.equal(mapToolAllowance("rm -rf ~ # mcp__fluffy-mind__add_topic", options), null);
  assert.equal(mapToolAllowance("mcp__other__add_topic", options), null);
  assert.equal(mapToolAllowance("mcp__fluffy-mind__add_topic && rm -rf ~", options), null);
  assert.equal(mapToolAllowance("mcp__fluffy-mind__add_topic", [{ optionId: "no", kind: "reject_once" }]), null);
});
