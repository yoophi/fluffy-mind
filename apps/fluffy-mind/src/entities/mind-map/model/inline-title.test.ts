import assert from "node:assert/strict";
import test from "node:test";
import { renderInlineTitle } from "./inline-title.ts";

test("renders inline formatting inside literal block markers", () => {
  assert.equal(renderInlineTitle("# **bold**\n- *em* ~~old~~ `code`"),
    "# <strong>bold</strong>\n- <em>em</em> <s>old</s> <code>code</code>");
  assert.equal(renderInlineTitle("> quote\n\n```js\nexample\n```"), "> quote\n\n```js\nexample\n```".replace(">", "&gt;"));
});
test("preserves source HTML as text and renders noninteractive link labels", () => {
  assert.equal(renderInlineTitle("<b> [**label**](https://example.org)"),
    '&lt;b&gt; <span class="topic-link-label"><strong>label</strong></span>');
  assert.equal(renderInlineTitle("![<tag>](image.png)"), "&lt;tag&gt;");
});
