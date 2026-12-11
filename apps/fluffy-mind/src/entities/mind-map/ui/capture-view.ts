/// <reference types="vite/client" />

/** Pixel scale for a capture: device resolution, shrunk so the long side fits maxSide. */
export function captureScale(width: number, height: number, pixelRatio: number, maxSide = Infinity) {
  return Math.min(pixelRatio, maxSide / Math.max(width, height, 1));
}

function inlineStyles(source: Element, target: Element) {
  const computed = getComputedStyle(source);
  const style = (target as HTMLElement).style;
  for (const name of Array.from(computed)) style.setProperty(name, computed.getPropertyValue(name), computed.getPropertyPriority(name));
  for (let i = 0; i < source.children.length; i++) inlineStyles(source.children[i], target.children[i]);
}

/** Draws the visible mind map canvas, as on screen, into a new canvas element. */
export async function captureView(maxSide?: number) {
  const surface = document.querySelector<HTMLElement>(".mindmap-surface");
  if (!surface) throw new Error("No canvas to capture.");
  const { width, height } = surface.getBoundingClientRect();
  const clone = surface.cloneNode(true) as HTMLElement;
  inlineStyles(surface, clone);
  clone.style.setProperty("position", "relative");
  clone.style.setProperty("inset", "0");
  clone.style.setProperty("margin", "0");
  // shortcut: embeds only the Latin Geist face; Hangul and other scripts use system fonts, which an SVG image can still reach.
  const { default: geistLatin } = await import("@fontsource-variable/geist/files/geist-latin-wght-normal.woff2?inline");
  const font = `@font-face { font-family: "Geist Variable"; font-weight: 100 900; src: url(${geistLatin}) format("woff2"); }`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><style>${font}</style>`
    + `<foreignObject width="100%" height="100%">${new XMLSerializer().serializeToString(clone)}</foreignObject></svg>`;
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await image.decode();

  const scale = captureScale(width, height, window.devicePixelRatio || 1, maxSide);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not create an image canvas.");
  context.fillStyle = getComputedStyle(document.body).backgroundColor;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.scale(scale, scale);
  context.drawImage(image, 0, 0, width, height);
  return canvas;
}
