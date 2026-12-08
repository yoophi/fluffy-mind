import assert from "node:assert/strict";
import test from "node:test";
import { bindDocumentSession, documentSession } from "./document-session.ts";

function memory(initial?: string) {
  let value = initial ?? null;
  return { getItem: () => value, setItem: (_key: string, next: string) => { value = next; } };
}

test("a document keeps its session, and each path has its own", () => {
  const store = memory();
  assert.equal(documentSession("/a.yaml", store), null);
  bindDocumentSession("/a.yaml", { agent: "codex", session: "s1" }, store);
  bindDocumentSession("/b.yaml", { agent: "claude-code", session: "s2" }, store);
  assert.deepEqual(documentSession("/a.yaml", store), { agent: "codex", session: "s1" });
  assert.deepEqual(documentSession("/b.yaml", store), { agent: "claude-code", session: "s2" });
});

test("binding again replaces the session", () => {
  const store = memory();
  bindDocumentSession("/a.yaml", { agent: "codex", session: "s1" }, store);
  bindDocumentSession("/a.yaml", { agent: "claude-code", session: "s3" }, store);
  assert.deepEqual(documentSession("/a.yaml", store), { agent: "claude-code", session: "s3" });
});

test("damaged storage reads as no session", () => {
  assert.equal(documentSession("/a.yaml", memory("not json")), null);
  assert.equal(documentSession("/a.yaml", memory('{"/a.yaml":{"agent":1}}')), null);
});
