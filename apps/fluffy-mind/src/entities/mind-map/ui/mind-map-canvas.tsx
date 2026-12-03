import { Button } from "@yoophi/ui/components/button";
import { GitFork, Maximize, Minus, NotebookText, Plus, Waypoints } from "lucide-react";
import { flushSync } from "react-dom";
import { type CSSProperties, type KeyboardEvent, type PointerEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { SavedLayout } from "../api/documents";
import type { BranchSide, MoveTarget } from "../model/document";
import { layoutMap, type MapLayout, type PlacedNode } from "../model/layout";
import { animateNodeTree, treeRadius } from "../model/tree-layout";
import { isComposing, titleKeyAction, useKeyProxy, useLatest } from "../../../shared/key-proxy";
import { findDrop, type DropTarget } from "./drop-target";
import { useViewport, type Size, type View } from "./use-viewport";
import "./mind-map-canvas.css";

type Gesture =
  | { kind: "pan"; pointer: number; x: number; y: number; view: View }
  | { kind: "graph"; pointer: number; x: number; y: number; node: PlacedNode; moved: boolean; view: View }
  | { kind: "node"; pointer: number; x: number; y: number; node: PlacedNode; moved: boolean };

export type CanvasView = "mind_map" | "node_graph";

type Props = {
  layout: MapLayout;
  initialLayout?: SavedLayout | null;
  snapshot?: { current: SavedLayout | null };
  selectedId: string;
  editingId: string | null;
  disabled?: boolean;
  onOpenNote?: (id: string) => void;
  onSelect: (id: string, view: CanvasView) => void;
  onEdit: (id: string) => void;
  onInsert?: (sibling: boolean) => void;
  onRename: (id: string, title: string) => void;
  onCancelEdit: () => void;
  onMove: (id: string, target: MoveTarget) => void;
};

export function MindMapCanvas({ initialView, ...props }: Props & { initialView?: CanvasView }) {
  const [nodeGraph, setNodeGraph] = useState(initialView === "node_graph");
  return (
    <section className="mindmap-canvas" aria-label={nodeGraph ? "그래프 캔버스" : "Mind map canvas"}>
      <div className="mindmap-layer" inert={nodeGraph} style={{ visibility: nodeGraph ? "hidden" : "visible" }}>
        <CanvasSurface {...props} nodeGraph={false} editingId={nodeGraph ? null : props.editingId} />
      </div>
      {nodeGraph && <div className="mindmap-layer"><CanvasSurface {...props} nodeGraph initialLayout={null} snapshot={undefined} /></div>}
      <div className="canvas-view-switch" role="group" aria-label="캔버스 보기">
        {[
          { label: "마인드맵으로 보기", icon: GitFork, graph: false },
          { label: "그래프로 보기", icon: Waypoints, graph: true },
        ].map(({ label, icon: Icon, graph }) => (
          <Button key={label} type="button" size="icon" variant={nodeGraph === graph ? "secondary" : "ghost"}
            aria-label={label} aria-pressed={nodeGraph === graph} onClick={() => setNodeGraph(graph)}>
            <Icon size={16} aria-hidden="true" />
            <span className="canvas-view-tooltip" aria-hidden="true">{label}</span>
          </Button>
        ))}
      </div>
    </section>
  );
}

function CanvasSurface({ nodeGraph, layout: source, initialLayout, snapshot, selectedId, editingId, disabled, onOpenNote, onSelect, onEdit, onInsert, onRename, onCancelEdit, onMove }: Props & { nodeGraph: boolean }) {
  const area = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [sizes, setSizes] = useState<ReadonlyMap<string, Size>>(new Map());
  const originalTree = useRef(source);
  const [graphFrame, setGraphFrame] = useState<{ source: MapLayout; layout: MapLayout } | null>(null);
  const previousFrame = useRef<MapLayout | null>(null);
  const graph = useRef<ReturnType<typeof animateNodeTree> | null>(null);
  useLayoutEffect(() => {
    if (!nodeGraph) return;
    const simulation = animateNodeTree(source, sizes, previousFrame.current, frame => {
      previousFrame.current = frame;
      setGraphFrame({ source, layout: frame });
    });
    graph.current = simulation;
    return () => { simulation.stop(); graph.current = null; };
  }, [nodeGraph, source, sizes]);
  const staticLayout = useMemo(() => nodeGraph ? source : layoutMap({
    version: 1, rootId: source.nodes[0].id, nodes: source.nodes,
  }, sizes, initialLayout, originalTree.current), [nodeGraph, source, sizes, initialLayout]);
  const layout = nodeGraph && graphFrame?.source === source ? graphFrame.layout : staticLayout;
  const [draft, setDraft] = useState<string | null>(null);

  useLayoutEffect(() => {
    const elements = Array.from(stage.current!.querySelectorAll<HTMLElement>(".mindmap-node"));
    function measure() {
      const next = new Map(elements.map(el => [el.dataset.nodeId!, { width: el.offsetWidth, height: el.offsetHeight }]));
      setSizes(previous => previous.size === next.size && elements.every(el => {
        const id = el.dataset.nodeId!;
        return previous.get(id)?.width === next.get(id)!.width && previous.get(id)?.height === next.get(id)!.height;
      }) ? previous : next);
    }
    measure();
    const observer = new ResizeObserver(measure);
    elements.forEach(el => observer.observe(el));
    return () => observer.disconnect();
  }, [source, editingId]);

  useLayoutEffect(() => { setDraft(null); }, [editingId]);
  function focusTopic(id: string) {
    stage.current?.querySelector<HTMLElement>(`.mindmap-node[data-node-id="${CSS.escape(id)}"] .mindmap-topic-keys`)?.focus({ preventScroll: true });
  }
  const keys = useKeyProxy({ selectedId, focus: focusTopic, save: onRename, enabled: !nodeGraph });
  const live = useLatest({ layout, onInsert, onSelect });
  const isTopicKey = (key: string) => key === "Enter" || key === "Tab" || key.startsWith("Arrow");
  function runTopicKey(key: string, id: string) {
    const { layout, onInsert, onSelect } = live.current;
    const node = layout.byId.get(id);
    if (!node) return;
    if (key === "Enter" || key === "Tab") return onInsert?.(key === "Enter");
    const byY = (items: PlacedNode[]) => items.sort((a, b) => a.y - b.y);
    let next: PlacedNode | undefined;
    if (key === "ArrowUp" || key === "ArrowDown") {
      const siblings = byY(layout.nodes.filter(item => item.parentId === node.parentId && item.direction === node.direction));
      next = siblings[siblings.indexOf(node) + (key === "ArrowUp" ? -1 : 1)];
    } else {
      // Arrows follow the screen: outward opens the first child, inward goes to the parent.
      const side: BranchSide = key === "ArrowRight" ? "right" : "left";
      next = node.parentId === null || node.direction === side
        ? byY(layout.nodes.filter(item => item.parentId === node.id && item.direction === side))[0]
        : layout.byId.get(node.parentId);
    }
    if (!next) return;
    const nextId = next.id;
    flushSync(() => onSelect(nextId, "mind_map"));
    focusTopic(nextId);
  }
  // While typing a title, Up/Down/Tab save it and then act; Left/Right do so only once the caret can't move further.
  function commitsTitle(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (nodeGraph || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return false;
    const { selectionStart, selectionEnd, value } = event.currentTarget;
    if (event.key === "ArrowLeft") return selectionStart === 0 && selectionEnd === 0;
    if (event.key === "ArrowRight") return selectionStart === value.length && selectionEnd === value.length;
    return ["ArrowUp", "ArrowDown", "Tab"].includes(event.key);
  }
  const gesture = useRef<Gesture | null>(null);
  const ignorePointerClick = useRef(false);
  const { size, view, setView, zoomAt, keepInView, fitMap } = useViewport(area, layout, initialLayout);
  const [panning, setPanning] = useState(false);
  const [dragging, setDragging] = useState<{ title: string; id: string; x: number; y: number; target: DropTarget } | null>(null);
  useLayoutEffect(() => {
    if (!snapshot) return;
    snapshot.current = {
      engine: "branch-underline-v1",
      boxes: Object.fromEntries(layout.nodes.map(({ id, x, y, width, height }) => [id, { x, y, width, height }])),
      viewport: { centerX: (size.width / 2 - view.x) / view.scale, centerY: (size.height / 2 - view.y) / view.scale, zoom: view.scale },
    };
  }, [layout, size, view.x, view.y, view.scale, snapshot]);

  useEffect(() => {
    const node = (nodeGraph ? previousFrame.current : staticLayout)?.byId.get(selectedId);
    if (node) keepInView(node);
  }, [selectedId, size, nodeGraph, staticLayout]);

  function dropAt(node: PlacedNode, x: number, y: number) {
    return findDrop(layout, node, (x - view.x) / view.scale, (y - view.y) / view.scale);
  }

  function startGesture(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || gesture.current) return;
    ignorePointerClick.current = false;
    const element = event.target instanceof Element ? event.target : null;
    const button = element?.closest<HTMLButtonElement>("button[data-node-id]");
    if (button) {
      const node = layout.byId.get(button.dataset.nodeId ?? "");
      if (disabled || !node || (!nodeGraph && node.parentId === null)) return;
      const start = { pointer: event.pointerId, x: event.clientX, y: event.clientY, node, moved: false };
      gesture.current = nodeGraph ? { ...start, kind: "graph", view } : { ...start, kind: "node" };
      button.setPointerCapture(event.pointerId);
    } else if (!element?.closest("button, input, form")) {
      gesture.current = { kind: "pan", pointer: event.pointerId, x: event.clientX, y: event.clientY, view };
      event.currentTarget.setPointerCapture(event.pointerId);
      setPanning(true);
    }
  }

  function moveGesture(event: PointerEvent<HTMLDivElement>) {
    const current = gesture.current;
    if (current?.pointer !== event.pointerId) return;
    const dx = event.clientX - current.x;
    const dy = event.clientY - current.y;
    if (current.kind === "pan") {
      setView({ ...current.view, x: current.view.x + dx, y: current.view.y + dy });
    } else {
      if (!current.moved && Math.hypot(dx, dy) < 5) return;
      ignorePointerClick.current = true;
      if (current.kind === "graph") {
        if (!current.moved) setView(current.view);
        current.moved = true;
        graph.current?.move(current.node.id,
          current.node.x + current.node.width / 2 + dx / current.view.scale,
          current.node.y + treeRadius(current.node.depth) + dy / current.view.scale);
        return;
      }
      current.moved = true;
      const bounds = event.currentTarget.getBoundingClientRect();
      const x = event.clientX - bounds.left;
      const y = event.clientY - bounds.top;
      setDragging({ title: current.node.title, id: current.node.id, x, y, target: dropAt(current.node, x, y) });
    }
  }

  function stopGesture(event: PointerEvent<HTMLDivElement>, commit: boolean) {
    const current = gesture.current;
    if (current?.pointer !== event.pointerId) return;
    gesture.current = null;
    setPanning(false);
    setDragging(null);
    if (current.kind === "graph" && current.moved) graph.current?.release(current.node.id);
    if (!commit || current.kind !== "node" || !current.moved) return;

    const bounds = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - bounds.left;
    const y = event.clientY - bounds.top;
    if (x < 0 || y < 0 || x > bounds.width || y > bounds.height) return;
    const target = dropAt(current.node, x, y);
    if (target.kind === "invalid") return;
    onSelect(current.node.id, nodeGraph ? "node_graph" : "mind_map");
    if (target.kind === "parent") {
      onMove(current.node.id, { parentId: target.id, side: target.side, beforeId: null });
    } else if (target.kind === "sibling") {
      onMove(current.node.id, target);
    }
  }

  return (
    <div data-node-tree={nodeGraph}>
      <div
        className="mindmap-surface"
        ref={area}
        data-panning={panning || dragging !== null}
        onPointerDown={startGesture}
        onPointerMove={moveGesture}
        onPointerUp={(event) => stopGesture(event, true)}
        onPointerCancel={(event) => stopGesture(event, false)}
        onLostPointerCapture={(event) => stopGesture(event, false)}
      >
        <div ref={stage} className="mindmap-stage" style={{ width: layout.width, height: layout.height, transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}>
          <svg className="mindmap-edges" aria-hidden="true" width={layout.width} height={layout.height}>
            {layout.nodes.map((node) => {
              const parent = node.parentId === null ? undefined : layout.byId.get(node.parentId);
              if (!parent) return null;
              if (nodeGraph) return <line key={node.id}
                x1={parent.x + parent.width / 2} y1={parent.y + treeRadius(parent.depth)}
                x2={node.x + node.width / 2} y2={node.y + treeRadius(node.depth)} />;
              const left = node.direction === "left";
              const x1 = parent.x + (left ? 0 : parent.width);
              const x2 = node.x + (left ? node.width : 0);
              const y1 = parent.y + (parent.depth === 0 ? parent.height / 2 : parent.height);
              const y2 = node.y + node.height;
              const mid = (x1 + x2) / 2;
              const end = node.x + (left ? 0 : node.width);
              const hue = (195 + node.branch * 137.508) % 360;
              return <path key={node.id} data-branch={node.branch}
                stroke={`hsl(${hue} 68% 64%)`} strokeWidth={1 + 4 / node.depth}
                d={`M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2} H ${end}`} />;

            })}
          </svg>
          {layout.nodes.map((node) => {
            const position = { left: node.x, top: node.y };
            const appearance = {
              className: "mindmap-node",
              "data-node-id": node.id,
              "data-root": node.depth === 0,
              "data-branch": node.branch,
              "data-selected": selectedId === node.id,
              "data-dragged": dragging?.id === node.id,
              "data-drop": dragging?.target.kind !== "sibling" && dragging?.target.id === node.id
                ? dragging.target.kind : undefined,
              style: { ...position, color: node.color, ...(nodeGraph && {
                "--diameter": `${treeRadius(node.depth) * 2}px`,
                "--node-fill": ["#ff6b6b", "#4ecdc4", "#45b7d1", "#96ceb4"][Math.min(node.depth, 3)],
              }) } as CSSProperties,
            };
            if (editingId === node.id) {
              return <form key={node.id} {...appearance} onSubmit={(event) => {
                event.preventDefault();
                onRename(node.id, String(new FormData(event.currentTarget).get("title") ?? ""));
              }}>
                <span className="mindmap-node-title" aria-hidden="true">{(draft ?? node.title) + "\u200b"}</span>
                <textarea autoFocus aria-label="Topic title" name="title"
                  defaultValue={node.title}
                  onChange={event => setDraft(event.currentTarget.value)}
                  onFocus={event => event.currentTarget.select()}
                  onBlur={event => onRename(node.id, event.currentTarget.value)}
                  onKeyDown={event => {
                    const action = titleKeyAction(event, commitsTitle(event));
                    if (!action) return;
                    event.preventDefault();
                    event.stopPropagation();
                    const form = event.currentTarget.form;
                    flushSync(() => { if (action === "cancel") onCancelEdit(); else form?.requestSubmit(); });
                    focusTopic(node.id);
                    if (action === "move") runTopicKey(event.key, node.id);
                  }}
                />
              </form>;
            }
            return (
              <div key={node.id} {...appearance} className="mindmap-node mindmap-topic" data-typing={keys.typing === node.id}>
                <button
                  type="button"
                  className="mindmap-topic-select"
                  data-node-id={node.id}
                  aria-label={node.title}
                  aria-pressed={selectedId === node.id}
                  disabled={disabled}
                  title={node.title}
                  onClick={(event) => {
                    if (event.detail !== 0 && ignorePointerClick.current) return;
                    if (nodeGraph) return onSelect(node.id, "node_graph");
                    flushSync(() => onSelect(node.id, "mind_map"));
                    focusTopic(node.id);
                  }}
                  onDoubleClick={() => {
                    if (!ignorePointerClick.current) onEdit(node.id);
                  }}
                >
                  <span className="mindmap-node-title">{keys.typing === node.id ? (draft ?? "") + "\u200b" : node.title}</span>
                </button>
                {!nodeGraph && selectedId === node.id && <textarea className="mindmap-topic-keys" aria-label={node.title}
                  data-key-proxy={keys.typing === node.id ? "typing" : "idle"} disabled={disabled} rows={1}
                  onInput={event => { keys.setTyping(node.id); setDraft(event.currentTarget.value); }}
                  onFocus={keys.onFocus} onBlur={event => keys.onBlur(event, node.id)}
                  onKeyDown={(event) => {
                    if (keys.typing === node.id) {
                      const action = titleKeyAction(event, commitsTitle(event));
                      if (!action) return;
                      event.preventDefault();
                      event.stopPropagation();
                      const input = event.currentTarget;
                      flushSync(() => keys.finish(input, node.id, action !== "cancel"));
                      if (action === "move") runTopicKey(event.key, node.id);
                      return;
                    }
                    // Idle: printable keys fall through as text and start typing; the rest navigate or create.
                    if (isComposing(event) || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
                    if (!isTopicKey(event.key)) return;
                    event.preventDefault();
                    event.stopPropagation();
                    runTopicKey(event.key, node.id);
                  }} />}
                {node.note && <button className="canvas-note-icon" type="button"
                  aria-label={`노트 보기: ${node.title}`} disabled={disabled}
                  onClick={() => onOpenNote?.(node.id)}><NotebookText size={14} /></button>}
              </div>
            );
          })}
          {dragging?.target.kind === "sibling" && (
            <div className="mindmap-insertion" style={{ left: dragging.target.x, top: dragging.target.y, width: dragging.target.width }} />
          )}
        </div>
        {dragging && (
          <div aria-hidden="true" className="mindmap-drag-preview" data-invalid={dragging.target.kind === "invalid"} style={{ left: dragging.x + 13, top: dragging.y + 13 }}>
            {dragging.title}
          </div>
        )}
      </div>
      {!nodeGraph && <p className="mindmap-drag-tip">Drag between topics to reorder or switch sides. Drop onto a topic to move under it.</p>}
      <div className="mindmap-zoom" role="group" aria-label="Canvas zoom">
        <Button type="button" variant="ghost" size="icon" aria-label="Zoom out" title="Zoom out" onClick={() => zoomAt(0.8, size.width / 2, size.height / 2)}><Minus size={16} /></Button>
        <output aria-label="Zoom level">{Math.max(1, Math.round(view.scale * 100))}%</output>
        <Button type="button" variant="ghost" size="icon" aria-label="Zoom in" title="Zoom in" onClick={() => zoomAt(1.25, size.width / 2, size.height / 2)}><Plus size={16} /></Button>
        <Button type="button" variant="ghost" size="icon" className="mindmap-fit" aria-label="Fit map" title="Fit map" onClick={fitMap}><Maximize size={15} /></Button>
      </div>
    </div>
  );
}
