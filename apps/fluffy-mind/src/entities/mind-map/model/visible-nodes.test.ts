import assert from "node:assert/strict";
import test from "node:test";
import { visibleNodes } from "./visible-nodes.ts";

test("nested collapsed branches retain their own state when the ancestor reopens", () => {
  const nodes = [
    { id: "root", parentId: null }, { id: "a", parentId: "root" },
    { id: "b", parentId: "a" }, { id: "c", parentId: "b" }, { id: "d", parentId: "root" },
  ];
  const collapsed = new Set(["a", "b"]);
  assert.deepEqual(visibleNodes(nodes, collapsed).map(node => node.id), ["root", "a", "d"]);
  collapsed.delete("a");
  assert.deepEqual(visibleNodes(nodes, collapsed).map(node => node.id), ["root", "a", "b", "d"]);
  collapsed.clear();
  assert.deepEqual(visibleNodes(nodes, collapsed), nodes);
});
