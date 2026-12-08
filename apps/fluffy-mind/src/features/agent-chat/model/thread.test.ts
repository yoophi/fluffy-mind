import assert from "node:assert/strict";
import test from "node:test";
import { threadRows } from "./thread.ts";

test("answer pieces join into one row per turn, with a paragraph break after a tool call", () => {
  const rows = threadRows([
    { sequence: 1, event: { type: "userMessage", text: "hi" } },
    { sequence: 2, event: { type: "agentMessage", text: "Hel" } },
    { sequence: 3, event: { type: "tool" } },
    { sequence: 4, event: { type: "agentMessage", text: "lo" } },
    { sequence: 5, event: { type: "userMessage", text: "again" } },
    { sequence: 6, event: { type: "agentMessage", text: "Y" } },
    { sequence: 7, event: { type: "agentMessage", text: "es" } },
  ]);
  assert.deepEqual(rows.map(row => [row.role, row.text]), [["user", "hi"], ["agent", "Hel\n\nlo"], ["user", "again"], ["agent", "Yes"]]);
});
