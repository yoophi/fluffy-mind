import assert from "node:assert/strict";
import test from "node:test";
import { demoMap } from "./document.ts";
import { addRoot, attachRoot, detachNode, placeRoot, reroot } from "./roots.ts";

test("reroot reverses only the ancestor path and retains all topics and other tree anchors", () => {
  const map = addRoot(demoMap(), { x: -180, y: 95 });
  const other = map.nodes[map.nodes.length - 1];
  const moved = placeRoot(map, "launch", { x: 177, y: 42 });
  const result = reroot(moved, "audience", { x: 412, y: 100 });
  const byId = new Map(result.nodes.map(node => [node.id, node]));
  assert.equal(result.nodes.length, map.nodes.length);
  assert.equal(result.rootId, "audience");
  assert.deepEqual(byId.get("audience")?.rootPosition, { x: 412, y: 100 });
  assert.equal(byId.get("audience")?.parentId, null);
  assert.equal(byId.get("strategy")?.parentId, "audience");
  assert.equal(byId.get("launch")?.parentId, "strategy");
  assert.equal(byId.get("launch")?.rootPosition, undefined);
  assert.equal(byId.get("creative")?.parentId, "launch");
  assert.equal(byId.get("creative")?.side, undefined);
  assert.deepEqual(byId.get(other.id), other);
});

test("detach and attach keep descendants, reject cycles, and promote the receiving primary root", () => {
  const original = demoMap();
  const detached = detachNode(original, "strategy", { x: 12, y: 34 });
  assert.equal(detached.nodes.find(node => node.id === "strategy")?.parentId, null);
  assert.deepEqual(detached.nodes.find(node => node.id === "audience"), original.nodes.find(node => node.id === "audience"));
  assert.equal(attachRoot(detached, "strategy", "strategy"), detached);
  assert.equal(attachRoot(detached, "strategy", "audience"), detached);
  const joined = attachRoot(detached, "strategy", "creative");
  assert.equal(joined.nodes.find(node => node.id === "strategy")?.parentId, "creative");
  assert.equal(joined.nodes.find(node => node.id === "strategy")?.rootPosition, undefined);
  assert.equal(joined.nodes.length, original.nodes.length);
  const reversed = attachRoot(detached, "launch", "audience");
  assert.equal(reversed.rootId, "strategy");
  assert.equal(reversed.nodes.find(node => node.id === "launch")?.parentId, "audience");
});
