import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import type { SavedLayout } from "../api/documents";
import type { MapLayout, PlacedNode } from "../model/layout";

export type View = { x: number; y: number; scale: number };
export type Size = { width: number; height: number };

const MAX_ZOOM = 32;

function fit(size: Size, layout: MapLayout): View {
  const padding = Math.min(112, size.width / 4, size.height / 4);
  const scale = Math.min(1, (size.width - padding) / layout.width, (size.height - padding) / layout.height);
  return {
    scale,
    x: (size.width - layout.width * scale) / 2 - layout.minX * scale,
    y: (size.height - layout.height * scale) / 2 - layout.minY * scale,
  };
}

/**
 * Pan and zoom of the canvas area: restores the saved viewport on first measurement,
 * fits the map when the panel resizes, and handles wheel scrolling and pinch zoom.
 */
export function useViewport(area: RefObject<HTMLDivElement | null>, layout: MapLayout, initialLayout: SavedLayout | null | undefined) {
  const [size, setSize] = useState<Size>({ width: 800, height: 560 });
  const [customView, setView] = useState<View | null>(null);
  const [restoreView, setRestoreView] = useState(true);
  const viewport = restoreView && initialLayout?.engine === "branch-underline-v1" ? initialLayout.viewport : null;
  const hasSavedView = viewport && [viewport.zoom, viewport.centerX, viewport.centerY].every(Number.isFinite)
    && viewport.zoom > 0 && viewport.zoom <= MAX_ZOOM;
  const defaultView = hasSavedView
    ? { scale: viewport.zoom, x: size.width / 2 - viewport.centerX * viewport.zoom, y: size.height / 2 - viewport.centerY * viewport.zoom }
    : fit(size, layout);
  const view = customView ?? defaultView;
  const defaultViewRef = useRef(defaultView);
  defaultViewRef.current = defaultView;

  useEffect(() => {
    if (!area.current) return;
    let previous: Size | undefined;
    const observer = new ResizeObserver(([{ contentRect }]) => {
      const { width, height } = contentRect;
      if (width <= 0 || height <= 0) return;
      if (previous) {
        const dx = (width - previous.width) / 2;
        const dy = (height - previous.height) / 2;
        setView(current => current && { ...current, x: current.x + dx, y: current.y + dy });
      }
      previous = { width, height };
      setSize(previous);
    });
    observer.observe(area.current);
    return () => observer.disconnect();
  }, [area]);

  const zoomAt = useCallback((factor: number, x: number, y: number) => {
    setView((custom) => {
      const current = custom ?? defaultViewRef.current;
      const scale = Math.min(MAX_ZOOM, Math.max(Math.min(0.05, current.scale), current.scale * factor));
      return {
        scale,
        x: x - (x - current.x) * scale / current.scale,
        y: y - (y - current.y) * scale / current.scale,
      };
    });
  }, []);

  useEffect(() => {
    const element = area.current;
    if (!element) return;
    function onWheel(event: WheelEvent) {
      event.preventDefault();
      const multiplier = event.deltaMode === 1 ? 16 : 1;
      if (event.ctrlKey || event.metaKey) {
        const bounds = element!.getBoundingClientRect();
        zoomAt(Math.exp(-event.deltaY * multiplier * 0.006), event.clientX - bounds.left, event.clientY - bounds.top);
      } else {
        setView((custom) => {
          const current = custom ?? defaultViewRef.current;
          return {
            ...current,
            x: current.x - event.deltaX * multiplier,
            y: current.y - event.deltaY * multiplier,
          };
        });
      }
    }
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [area, zoomAt]);

  /** Pans a user-positioned view just enough to show the node; a fitted view already shows it. */
  function keepInView(node: PlacedNode) {
    setView((current) => {
      if (!current) return null;
      const margin = 28;
      const left = node.x * current.scale + current.x;
      const top = node.y * current.scale + current.y;
      const maxLeft = Math.max(margin, size.width - node.width * current.scale - margin);
      const maxTop = Math.max(margin, size.height - node.height * current.scale - margin);
      const dx = Math.min(maxLeft, Math.max(margin, left)) - left;
      const dy = Math.min(maxTop, Math.max(margin, top)) - top;
      return dx !== 0 || dy !== 0 ? { ...current, x: current.x + dx, y: current.y + dy } : current;
    });
  }

  function fitMap() {
    setRestoreView(false);
    setView(null);
  }

  function fitOnce() {
    setView(fit(size, layout));
  }

  function zoomRegion(x1: number, y1: number, x2: number, y2: number) {
    const width = Math.abs(x2 - x1), height = Math.abs(y2 - y1);
    if (Math.min(width, height) < 5) return;
    const scale = Math.min(MAX_ZOOM, view.scale * Math.min(size.width / width, size.height / height));
    setView({ scale, x: size.width / 2 - ((x1 + x2) / 2 - view.x) * scale / view.scale,
      y: size.height / 2 - ((y1 + y2) / 2 - view.y) * scale / view.scale });
  }

  return { size, view, setView, zoomAt, keepInView, fitMap, fitOnce, zoomRegion, fitting: !customView && !hasSavedView };
}
