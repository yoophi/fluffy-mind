import assert from "node:assert/strict";
import test from "node:test";
import { demoMap, documentTitle, withDocumentTitle } from "./document.ts";

test("the default title follows the primary root, including multiline topics", () => {
  const map = demoMap();
  const root = map.nodes.shift()!;
  map.nodes.push({ ...root, title: "출시\n계획" });
  assert.equal(documentTitle(map), "출시 계획");
  assert.equal(withDocumentTitle(map, null), map);
});

test("a custom document title leaves nodes intact and clearing it follows the root again", () => {
  const map = demoMap();
  const renamed = withDocumentTitle(map, "  검토용  ");
  assert.equal(renamed.nodes, map.nodes);
  assert.equal(documentTitle(renamed), "검토용");
  assert.equal(withDocumentTitle(renamed, "검토용"), renamed);
  const edited = { ...renamed, nodes: [{ ...map.nodes[0], title: "New topic" }] };
  assert.equal(documentTitle(edited), "검토용");
  assert.equal(documentTitle(withDocumentTitle(edited, null)), "New topic");
  assert.equal(documentTitle(withDocumentTitle(edited, "  ")), "New topic");
});

test("document titles count Unicode code points and reject embedded control characters", () => {
  const map = demoMap();
  const longest = "📝".repeat(160);
  assert.equal(withDocumentTitle(map, longest).title, longest);
  for (const title of [longest + "x", "a\nb", "a\0b", "a\u2028b"]) {
    assert.throws(() => withDocumentTitle(map, title), /single line/);
  }
});
