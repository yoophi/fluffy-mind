import { visibleNodes } from "../model/visible-nodes";
import { TopicTitle } from "./topic-title";
import { Toolbar, IconButton } from "@yoophi/app-kit-react";
import { Button } from "@yoophi/ui/components/button";
import { Focus, ScanSearch, Lock, Unlock, GitFork, Maximize, Minus, NotebookText, Plus, Waypoints } from "lucide-react";
import { flushSync } from "react-dom";
import { type CSSProperties, type PointerEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { SavedLayout } from "../api/documents";
import type { BranchSide, MoveTarget } from "../model/document";
import { layoutMap, type MapLayout, type PlacedNode } from "../model/layout";
import { animateNodeTree, placedLayout, treeRadius } from "../model/tree-layout";
import { isComposing, inspectorInput, useLatest } from "../../../shared/key-proxy";
import { findDrop, type DropTarget } from "./drop-target";
import { useViewport, type Size, type View } from "./use-viewport";
import { ChildProgress, TopicIcon } from "./task-status";
import "./mind-map-canvas.css";

type Point = { x: number; y: number };
type Gesture =
  | { kind: "root"; pointer: number; x: number; y: number; node: PlacedNode; moved: boolean }
  | { kind: "region"; pointer: number; x: number; y: number }
  | { kind: "pan"; background?: boolean; moved?: boolean; pointer: number; x: number; y: number; view: View }
  | { kind: "graph"; pointer: number; x: number; y: number; node: PlacedNode; moved: boolean; view: View }
  | { kind: "node"; pointer: number; x: number; y: number; node: PlacedNode; moved: boolean };

export type CanvasView = "mind_map" | "node_graph";

type Props = {
  viewportCommand?: { mode: "fit_view" | "free" | "once" };
  layout: MapLayout;
  initialLayout?: SavedLayout | null;
  snapshot?: { current: SavedLayout | null };
  selectedId: string | null;
  onAttachRoot?: (id: string, targetId: string) => void;
  onRootAction?: (action: "add" | "move" | "reroot" | "detach", id: string, point: Point) => void;
  onDeselect?: () => void;
  disabled?: boolean;
  onOpenNote?: (id: string) => void;
  onSelect: (id: string, view: CanvasView) => void;
  onEdit: (id: string, seed?: string) => void;
  onInsert?: (sibling: boolean) => void;
  onMove: (id: string, target: MoveTarget) => void;
};

export function MindMapCanvas({ initialView, ...props }: Props & { initialView?: CanvasView }) {
  const [nodeGraph, setNodeGraph] = useState(initialView === "node_graph");
  const [visitedGraph, setVisitedGraph] = useState(nodeGraph);
  const [locked, setLocked] = useState(false);
  const controls = { locked, toggleLock: () => setLocked(value => !value) };
  return (
    <section className="mindmap-canvas" aria-label={nodeGraph ? "그래프 캔버스" : "Mind map canvas"}>
      <div className="mindmap-layer" inert={nodeGraph} style={{ visibility: nodeGraph ? "hidden" : "visible" }}>
        <CanvasSurface {...props} {...controls} active={!nodeGraph} nodeGraph={false} />
      </div>
      {visitedGraph && <div className="mindmap-layer" inert={!nodeGraph} style={{ visibility: nodeGraph ? "visible" : "hidden" }}><CanvasSurface {...props} {...controls} active={nodeGraph} nodeGraph initialLayout={null} snapshot={undefined} /></div>}
      <div className="canvas-view-switch" role="group" aria-label="캔버스 보기">
        {[
          { label: "마인드맵으로 보기", icon: GitFork, graph: false },
          { label: "그래프로 보기", icon: Waypoints, graph: true },
        ].map(({ label, icon: Icon, graph }) => (
          <Button key={label} type="button" size="icon" variant={nodeGraph === graph ? "secondary" : "ghost"}
            aria-label={label} aria-pressed={nodeGraph === graph} onClick={() => { if (graph) setVisitedGraph(true); setNodeGraph(graph); }}>
            <Icon size={16} aria-hidden="true" />
            <span className="canvas-view-tooltip" aria-hidden="true">{label}</span>
          </Button>
        ))}
      </div>
    </section>
  );
}

function CanvasSurface({ active, locked, toggleLock, viewportCommand, nodeGraph, layout: source, initialLayout, snapshot, selectedId, onDeselect, onAttachRoot, onRootAction, disabled, onOpenNote, onSelect, onEdit, onInsert, onMove }: Props & { nodeGraph: boolean; active: boolean; locked: boolean; toggleLock: () => void }) {
  const area = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [sizes, setSizes] = useState<ReadonlyMap<string, Size>>(new Map());
  const originalTree = useRef(source);
  const [graphFrame, setGraphFrame] = useState<{ source: MapLayout; layout: MapLayout } | null>(null);
  const previousFrame = useRef<MapLayout | null>(null);
  const graph = useRef<ReturnType<typeof animateNodeTree> | null>(null);
  useLayoutEffect(() => {
    if (!nodeGraph || !active) return;
    const simulation = animateNodeTree(source, sizes, previousFrame.current, frame => {
      previousFrame.current = frame;
      setGraphFrame({ source, layout: frame });
    });
    graph.current = simulation;
    return () => { simulation.stop(); graph.current = null; };
  }, [nodeGraph, active, source, sizes]);
  const [rootDrag, setRootDrag] = useState<{ id: string; point: Point } | null>(null);
  const [menu, setMenu] = useState<{ id: string | null; local: Point; world: Point } | null>(null);
  const staticLayout = useMemo(() => nodeGraph ? source : layoutMap({
    version: 1, rootId: source.nodes[0].id, nodes: rootDrag ? source.nodes.map(n => n.id === rootDrag.id ? { ...n, rootPosition: rootDrag.point } : n) : source.nodes,
  }, sizes, initialLayout, originalTree.current), [nodeGraph, source, sizes, initialLayout, rootDrag]);
  const fullLayout = useMemo(() => {
    if (!nodeGraph || graphFrame?.source !== source) return staticLayout;
    const frame = graphFrame.layout;
    if (!rootDrag) return frame;
    const root = frame.byId.get(rootDrag.id);
    if (!root) return frame;
    let inTree = false;
    return placedLayout(frame.nodes.map(node => {
      if (node.parentId === null) inTree = node.id === root.id;
      return inTree ? { ...node, x: node.x + rootDrag.point.x - root.x, y: node.y + rootDrag.point.y - root.y } : node;
    }));
  }, [nodeGraph, graphFrame, source, staticLayout, rootDrag]);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const layout = useMemo(() => {
    const nodes = visibleNodes(fullLayout.nodes, collapsed);
    return nodes === fullLayout.nodes ? fullLayout : { ...fullLayout, nodes, byId: new Map(nodes.map(n => [n.id, n])) };
  }, [fullLayout, collapsed]);

  function toggleBranch(node: PlacedNode) {
    const next = new Set(collapsed);
    if (next.has(node.id)) next.delete(node.id);
    else next.add(node.id);
    setCollapsed(next);
    onSelect(node.id, nodeGraph ? "node_graph" : "mind_map");
  }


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
  }, [source]);


  function focusTopic(id: string) {
    stage.current?.querySelector<HTMLElement>(`.mindmap-node[data-node-id="${CSS.escape(id)}"] .mindmap-topic-keys`)?.focus({ preventScroll: true });
  }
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
  const gesture = useRef<Gesture | null>(null);
  const ignorePointerClick = useRef(false);
  const { size, view, setView, zoomAt, keepInView, fitMap, fitOnce, zoomRegion, fitting } = useViewport(area, layout, initialLayout);
  const [panning, setPanning] = useState(false);
  const [dragging, setDragging] = useState<{ title: string; id: string; x: number; y: number; target: DropTarget } | null>(null);
  const space = useRef(false);
  const spaceDragged = useRef(false);
  const [regionTool, setRegionTool] = useState(false);
  const [region, setRegion] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const received = useRef(viewportCommand);
  useLayoutEffect(() => {
    if (received.current === viewportCommand) return;
    received.current = viewportCommand;
    if (!active || !viewportCommand) return;
    if (viewportCommand.mode === "fit_view") fitMap();
    else if (viewportCommand.mode === "free") setView(view);
    else fitOnce();
  }, [viewportCommand, active]);

  function cancelGesture() {
    const current = gesture.current;
    gesture.current = null;
    if (current?.kind === "graph" && current.moved) graph.current?.release(current.node.id);
    if (current && area.current) {
      const capture = [area.current, ...area.current.querySelectorAll("button")].find(el => el.hasPointerCapture(current.pointer));
      capture?.releasePointerCapture(current.pointer);
    }
    setRootDrag(null);
    setMenu(null);
    setRegion(null);
    setRegionTool(false);
    setDragging(null);
    setPanning(false);
    space.current = false;
    spaceDragged.current = false;
  }

  useEffect(() => {
    if (!active) return;
    function down(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape" && menu) { setMenu(null); return; }
      if (event.key === "Escape" && (regionTool || gesture.current)) { cancelGesture(); return; }
      const el = event.target instanceof Element ? event.target : null;
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.ctrlKey || event.altKey || event.metaKey) return;
      const idle = el?.matches('[data-key-proxy="idle"]');
      if (el?.closest('textarea,input,select,[contenteditable="true"],[role="dialog"]') && !idle) return;
      if (event.code === "Space") {
        space.current = true;
        if (idle || el === document.body || el?.matches(".mindmap-surface")) event.preventDefault();
        return;
      }
      if (el !== document.body && !el?.closest(".mindmap-canvas")) return;
      if (idle) return;
      else if (["+", "="].includes(event.key)) zoomAt(1.25, size.width / 2, size.height / 2);
      else if (event.key === "-") zoomAt(0.8, size.width / 2, size.height / 2);
      else if (event.key.toLowerCase() === "f") fitOnce();
      else if (event.key.toLowerCase() === "l") { if (!event.repeat) toggleLock(); }
      else return;
      event.preventDefault();
    }
    function up(event: globalThis.KeyboardEvent) {
      if (event.code !== "Space") return;
      if (spaceDragged.current) event.preventDefault();
      spaceDragged.current = false;
      space.current = false;
    }
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", cancelGesture);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", cancelGesture);
    };
  });
  useEffect(() => {
    const kind = gesture.current?.kind;
    if (!active || (locked && (kind === "node" || kind === "graph"))) cancelGesture();
  }, [active, locked]);

  function point(event: PointerEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    return { x: Math.max(0, Math.min(bounds.width, event.clientX - bounds.left)),
      y: Math.max(0, Math.min(bounds.height, event.clientY - bounds.top)) };
  }

  useLayoutEffect(() => {
    if (!snapshot) return;
    snapshot.current = {
      engine: "branch-underline-v1",
      boxes: Object.fromEntries(fullLayout.nodes.map(({ id, x, y, width, height }) => [id, { x, y, width, height }])),
      viewport: { centerX: (size.width / 2 - view.x) / view.scale, centerY: (size.height / 2 - view.y) / view.scale, zoom: view.scale },
    };
  }, [fullLayout, size, view.x, view.y, view.scale, snapshot]);

  useEffect(() => {
    if (!selectedId) return;
    const node = (nodeGraph ? previousFrame.current : staticLayout)?.byId.get(selectedId);
    if (node) keepInView(node);
  }, [selectedId, nodeGraph]);

  function dropAt(node: PlacedNode, x: number, y: number) {
    return findDrop(layout, node, (x - view.x) / view.scale, (y - view.y) / view.scale);
  }

  function startGesture(event: PointerEvent<HTMLDivElement>) {
    if ((event.button !== 0 && event.button !== 1) || gesture.current) return;
    ignorePointerClick.current = false;
    const element = event.target instanceof Element ? event.target : null;
    if (element?.closest(".canvas-root-menu")) return;
    setMenu(null);
    const button = element?.closest<HTMLButtonElement>("button[data-node-id]");
    if (element?.closest("form, textarea, input, select")) return;
    if (space.current || event.button === 1 || regionTool) {
      event.preventDefault();
      ignorePointerClick.current = true;
      spaceDragged.current = space.current;
      if (regionTool && !space.current && event.button === 0) {
        gesture.current = { kind: "region", pointer: event.pointerId, ...point(event) };
      } else {
        gesture.current = { kind: "pan", pointer: event.pointerId, x: event.clientX, y: event.clientY, view };
        setPanning(true);
      }
      event.currentTarget.setPointerCapture(event.pointerId);
    } else if (button) {
      const node = layout.byId.get(button.dataset.nodeId ?? "");
      if (locked || disabled || !node) return;
      const start = { pointer: event.pointerId, x: event.clientX, y: event.clientY, node, moved: false };
      gesture.current = node.parentId === null ? { ...start, kind: "root" } : nodeGraph ? { ...start, kind: "graph", view } : { ...start, kind: "node" };
      button.setPointerCapture(event.pointerId);
    } else if (!element?.closest("button, input, form")) {
      event.currentTarget.focus({ preventScroll: true });
      gesture.current = { kind: "pan", background: true, pointer: event.pointerId, x: event.clientX, y: event.clientY, view };
      event.currentTarget.setPointerCapture(event.pointerId);
      setPanning(true);
    }
  }

  function moveGesture(event: PointerEvent<HTMLDivElement>) {
    const current = gesture.current;
    if (current?.pointer !== event.pointerId) return;
    const dx = event.clientX - current.x;
    const dy = event.clientY - current.y;
    if (current.kind === "region") {
      const { x, y } = point(event);
      setRegion({ x: Math.min(current.x, x), y: Math.min(current.y, y), width: Math.abs(x - current.x), height: Math.abs(y - current.y) });
    } else if (current.kind === "pan") {
      if (Math.hypot(dx, dy) > 3) current.moved = true;
      setView({ ...current.view, x: current.view.x + dx, y: current.view.y + dy });
    } else {
      if (!current.moved && Math.hypot(dx, dy) < 5) return;
      ignorePointerClick.current = true;
      if (current.kind === "root") {
        if (!current.moved) { setView(view); if (nodeGraph) graph.current?.stop(); }
        current.moved = true;
        setRootDrag({ id: current.node.id, point: { x: current.node.x + dx / view.scale, y: current.node.y + dy / view.scale } });
        return;
      }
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
    if (current.kind === "region") {
      const { x, y } = point(event);
      if (commit) zoomRegion(current.x, current.y, x, y);
      setRegion(null);
      setRegionTool(false);
    }
    if (commit && current.kind === "pan" && current.background && !current.moved) onDeselect?.();
    if (current.kind === "root") {
      setRootDrag(null);
      if (!commit || !current.moved) return;
      const pointer = point(event);
      const x = (pointer.x - view.x) / view.scale;
      const y = (pointer.y - view.y) / view.scale;
      const target = layout.nodes.find(node => {
        if (x < node.x || x > node.x + node.width || y < node.y || y > node.y + node.height) return false;
        let root = node;
        while (root.parentId !== null) root = layout.byId.get(root.parentId)!;
        return root.id !== current.node.id;
      });
      if (target) { onAttachRoot?.(current.node.id, target.id); return; }
      onRootAction?.("move", current.node.id, {
        x: current.node.x + (event.clientX - current.x) / view.scale,
        y: current.node.y + (event.clientY - current.y) / view.scale,
      });
    }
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

  // Change grid density by powers of two so dots remain readable at every zoom level.
  const gridSpacing = 24 * view.scale / 2 ** Math.floor(Math.log2(view.scale));
  return (
    <div data-node-tree={nodeGraph}>
      <div
        className="mindmap-surface"
        ref={area}
        tabIndex={0}
        data-region-tool={regionTool}
        style={{ backgroundSize: `${gridSpacing}px ${gridSpacing}px`, backgroundPosition: `${view.x}px ${view.y}px` }}
        data-panning={panning || dragging !== null}
        onContextMenu={event => {
          if (disabled || locked || !onRootAction) return;
          const target = event.target as Element;
          const topic = target.closest<HTMLElement>(".mindmap-node");
          if (!topic && target.closest("button")) return;
          const node = layout.byId.get(topic?.dataset.nodeId ?? "");
          event.preventDefault();
          if (node && !node.parentId) { setMenu(null); return; }
          const rect = event.currentTarget.getBoundingClientRect();
          const x = event.clientX - rect.left, y = event.clientY - rect.top;
          setMenu({ id: node?.id ?? null, local: { x: Math.max(0, Math.min(x, rect.width - 180)), y: Math.max(0, Math.min(y, rect.height - (node ? 76 : 40))) },
            world: node ? { x: node.x, y: node.y } : { x: (x - view.x) / view.scale, y: (y - view.y) / view.scale } });
        }}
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
          {fullLayout.nodes.map((node) => {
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
              style: { ...position, visibility: layout.byId.has(node.id) ? undefined : "hidden", ...(nodeGraph && {
                "--diameter": `${treeRadius(node.depth) * 2}px`,
                "--node-fill": ["#ff6b6b", "#4ecdc4", "#45b7d1", "#96ceb4"][Math.min(node.depth, 3)],
              }) } as CSSProperties,
            };
            return (
              <div key={node.id} {...appearance} className="mindmap-node mindmap-topic">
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
                  {node.photo && <img className="mindmap-photo" src={node.photo} alt="첨부 사진" draggable={false} />}
                  <TopicIcon node={node} /><span className="mindmap-node-title" style={{ color: node.color, fontSize: node.fontSize, lineHeight: node.fontSize ? 1.35 : undefined }}><TopicTitle title={node.title} /></span><ChildProgress node={node} />
                </button>
                {!nodeGraph && selectedId === node.id && <textarea className="mindmap-topic-keys" aria-label={node.title}
                  data-key-proxy="idle" disabled={disabled} rows={1}
                  {...inspectorInput(seed => onEdit(node.id, seed))}
                  onKeyDown={(event) => {
                    // Idle: printable keys fall through as text and start typing; the rest navigate or create.
                    if (isComposing(event) || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
                    if (!isTopicKey(event.key)) return;
                    event.preventDefault();
                    event.stopPropagation();
                    runTopicKey(event.key, node.id);
                  }} />}
                {node.subtreeDepth > 0 && <button type="button" className="canvas-branch-toggle" data-side={node.direction}
                  aria-expanded={!collapsed.has(node.id)} aria-label={`${node.title} 하위 노드 ${collapsed.has(node.id) ? "펼치기" : "접기"}`}
                  disabled={disabled} onClick={() => toggleBranch(node)}>{collapsed.has(node.id) ? <Plus size={13} aria-hidden="true" /> : <Minus size={13} aria-hidden="true" />}</button>}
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
        {menu && <div className="canvas-root-menu" style={{ left: menu.local.x, top: menu.local.y }}>
          <button type="button" autoFocus onClick={() => {
            setView(view);
            onRootAction?.(menu.id ? "reroot" : "add", menu.id ?? "", menu.world);
            setMenu(null);
          }}>{menu.id ? "이 노드를 루트로 설정" : "새 루트 노드 만들기"}</button>
          {menu.id && <button type="button" onClick={() => {
            setView(view);
            onRootAction?.("detach", menu.id!, menu.world);
            setMenu(null);
          }}>연결 끊기(Detach)</button>}
        </div>}
        {region && <div className="mindmap-region" style={{ left: region.x, top: region.y, width: region.width, height: region.height }} />}
        {dragging && (
          <div aria-hidden="true" className="mindmap-drag-preview" data-invalid={dragging.target.kind === "invalid"} style={{ left: dragging.x + 13, top: dragging.y + 13 }}>
            {dragging.title}
          </div>
        )}
      </div>
      {!nodeGraph && <p className="mindmap-drag-tip">Drag between topics to reorder or switch sides. Drop onto a topic to move under it.</p>}
      <Toolbar className="mindmap-zoom" aria-label="Canvas zoom">
        <IconButton type="button" aria-label="Zoom out" title="Zoom out (-)" onClick={() => zoomAt(0.8, size.width / 2, size.height / 2)}><Minus size={16} /></IconButton>
        <output aria-label="Zoom level">{Math.max(1, Math.round(view.scale * 100))}%</output>
        <IconButton type="button" aria-label="Zoom in" title="Zoom in (+)" onClick={() => zoomAt(1.25, size.width / 2, size.height / 2)}><Plus size={16} /></IconButton>
        <IconButton type="button" className="mindmap-fit" aria-label="Fit map" title="Fit map (F)" onClick={fitOnce}><Maximize size={15} /></IconButton>
        <IconButton type="button" aria-label="Keep map fitted" title="Keep map fitted" aria-pressed={fitting} onClick={() => fitting ? setView(view) : fitMap()}><Focus size={16} /></IconButton>
        <IconButton type="button" aria-label="Zoom to region" title="Zoom to region" aria-pressed={regionTool} onClick={() => setRegionTool(value => !value)}><ScanSearch size={16} /></IconButton>
        <IconButton type="button" aria-label="Lock objects" title="Lock objects (L)" aria-pressed={locked} onClick={toggleLock}>{locked ? <Lock size={16} /> : <Unlock size={16} />}</IconButton>
      </Toolbar>
    </div>
  );
}
