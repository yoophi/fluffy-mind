import assert from "node:assert/strict";
import test from "node:test";
import { readMessage, sessionNote, withMention } from "./message.ts";

test("an attached topic goes on the first line and reads back", () => {
  const mention = { id: "n-7", title: 'A "quoted"\ntitle' };
  const sent = withMention("설명해주세요", mention);
  assert.equal(sent, '@node#n-7 "A \\"quoted\\"\\ntitle"\n\n설명해주세요');
  assert.deepEqual(readMessage(sent), { text: "설명해주세요", mention });
  assert.deepEqual(readMessage(sessionNote("main") + sent), { text: "설명해주세요", mention });
});

test("a message without a topic is left as typed", () => {
  assert.equal(withMention("hi", null), "hi");
  assert.deepEqual(readMessage(sessionNote("main") + "hi"), { text: "hi", mention: null });
  assert.deepEqual(readMessage("@node#x not a title\n\nhi"), { text: "@node#x not a title\n\nhi", mention: null });
});
