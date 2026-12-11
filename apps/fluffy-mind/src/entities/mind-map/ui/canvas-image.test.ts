import assert from "node:assert/strict";
import test from "node:test";
import { localMarkers } from "./canvas-image.ts";

test("localMarkers points absolute marker references back into the picture and leaves data URLs alone", () => {
  const svg = `<path style="marker-end: url(&quot;tauri://localhost#1__type=arrowclosed&quot;); background: url(data:image/png;base64,AAAA)"/>`
    + `<path style="marker-end: url(&quot;http://localhost:1420/#m&quot;)"/>`;
  assert.equal(localMarkers(svg), `<path style="marker-end: url(&quot;#1__type=arrowclosed&quot;); background: url(data:image/png;base64,AAAA)"/>`
    + `<path style="marker-end: url(&quot;#m&quot;)"/>`);
});
