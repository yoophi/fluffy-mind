import { toSvg } from "html-to-image";

// Drawn only while the user works on the canvas: menus, drag previews, selection boxes.
const floating = ["canvas-root-menu", "mindmap-region", "mindmap-drag-preview", "mindmap-insertion", "mindmap-topic-keys"];

/** The canvas as drawn now as base64 PNG, without the floating UI, its long side at most `maxSide` pixels. */
export async function canvasPng(canvas: HTMLElement, maxSide = Infinity) {
  // the hidden view of the other canvas mode stays mounted but inert
  const view = canvas.querySelector<HTMLElement>(".mindmap-layer:not([inert]) .mindmap-surface");
  if (!view) throw new Error("The canvas is not drawn yet.");
  const { width, height } = view.getBoundingClientRect();
  const scale = Math.min(window.devicePixelRatio || 1, maxSide / Math.max(width, height, 1));
  // the surface itself is transparent: paint the first background behind it
  let background = "#ffffff";
  for (let element: Element | null = view; element; element = element.parentElement) {
    const color = getComputedStyle(element).backgroundColor;
    if (color !== "transparent" && color !== "rgba(0, 0, 0, 0)") { background = color; break; }
  }
  const svg = await toSvg(view, { filter: (node) => !floating.some((name) => (node as Element).classList?.contains(name)) });
  const image = new Image();
  image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(localMarkers(decodeURIComponent(svg.slice(svg.indexOf(",") + 1))));
  await image.decode();
  const out = document.createElement("canvas");
  out.width = Math.round(width * scale);
  out.height = Math.round(height * scale);
  const context = out.getContext("2d")!;
  context.fillStyle = background;
  context.fillRect(0, 0, out.width, out.height);
  context.drawImage(image, 0, 0, out.width, out.height);
  const url = out.toDataURL("image/png");
  return url.slice(url.indexOf(",") + 1);
}

/** WebKit computes `marker-end: url(#id)` as `url("tauri://localhost#id")`, which the picture cannot resolve, so arrowheads vanish. */
export function localMarkers(svg: string) {
  return svg.replace(/url\((&quot;|"|')?[a-z][\w+.-]*:\/\/[^"'&)#]*#/gi, "url($1#");
}
