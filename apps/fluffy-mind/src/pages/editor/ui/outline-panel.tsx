import { ChevronDown, ChevronRight, NotebookText, Plus } from "lucide-react";
import * as Tooltip from "@radix-ui/react-tooltip";
import { Button, Disclosure, Select } from "@yoophi/app-kit-react";
import { lazy, Suspense, useEffect, useImperativeHandle, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent, type Ref } from "react";
import { flushSync } from "react-dom";
import { canMoveTo, visibleNodes, statusLabels, TopicTitle, TopicIcon, ChildProgress, ProgressRing, type TaskStatus, type MapLayout, type MapNode, type MoveTarget } from "../../../entities/mind-map";
import { isComposing, inspectorInput, useLatest } from "../../../shared/key-proxy";

type Props = {
  layout: MapLayout;
  selectedId: string | null;
  disabled: boolean;
  select: (id: string) => void;
  edit: (id: string, seed?: string) => void;
  insert: () => void;
  openNote: (id: string, mode: "edit" | "view") => void;
  move: (id: string, target: MoveTarget) => void;
  ref?: Ref<OutlineHandle>;
};
/** Lets the page hand keyboard focus to a row without knowing the outline's markup. */
export type OutlineHandle = { focusRow: (id: string) => void };
type Placement = "before" | "after" | "inside";
type Marker = { rowId: string; placement: Placement | "invalid" };

function dropAt(list: HTMLElement, layout: MapLayout, id: string, x: number, y: number) {
  const row = document.elementFromPoint(x, y)?.closest<HTMLElement>("li[data-row-id]");
  if (!row || !list.contains(row)) return;
  const target = layout.byId.get(row.dataset.rowId!);
  const source = layout.byId.get(id);
  if (!target || !source) return;

  const rect = row.getBoundingClientRect();
  const edge = Math.min(rect.height * 0.28, 12);
  const placement: Placement = !target.parentId ? "inside"
    : y < rect.top + edge ? "before" : y > rect.bottom - edge ? "after" : "inside";
  const parent = placement === "inside" ? target : layout.byId.get(target.parentId!)!;
  if (id === target.id || !canMoveTo(layout, source, parent)) {
    return { marker: { rowId: target.id, placement: "invalid" } as Marker };
  }
  let beforeId: string | null = null;
  let markerId = target.id;
  if (placement === "before") beforeId = target.id;
  if (placement === "after") {
    const index = layout.nodes.findIndex(item => item.id === target.id);
    let next = index + 1;
    while (next < layout.nodes.length && layout.nodes[next].depth > target.depth) next++;
    markerId = layout.nodes[next - 1].id;
    const siblings = layout.nodes.filter(item => item.parentId === parent.id && item.id !== id);
    beforeId = siblings[siblings.findIndex(item => item.id === target.id) + 1]?.id ?? null;
  }
  const side = placement === "inside" || source.parentId === parent.id ? source.direction : target.direction;
  return { marker: { rowId: markerId, placement } as Marker, target: { parentId: parent.id, side, beforeId } satisfies MoveTarget };
}

const NotePreview = lazy(() => import("./note-preview"));

function OutlineNoteAction({ node, disabled, openNote }: Pick<Props, "disabled" | "openNote"> & { node: MapNode }) {
  const button = <button className="outline-note-action" type="button" disabled={disabled} data-has-note={Boolean(node.note)}
    aria-label={`${node.note ? "노트 보기" : "노트 추가"}: ${node.title}`}
    onClick={() => openNote(node.id, node.note ? "view" : "edit")}>
    {node.note ? <NotebookText size={14} /> : <Plus size={14} />}
  </button>;
  if (!node.note) return button;
  return <Tooltip.Root>
    <Tooltip.Trigger asChild>{button}</Tooltip.Trigger>
    <Tooltip.Portal>
      <Tooltip.Content className="outline-note-tooltip" side="right" sideOffset={6} collisionPadding={8} hideWhenDetached>
        <Suspense fallback={null}><NotePreview note={node.note} interactive={false} /></Suspense>
      </Tooltip.Content>
    </Tooltip.Portal>
  </Tooltip.Root>;
}

export function OutlinePanel({ layout, selectedId, disabled, select, edit, insert, openNote, move, ref }: Props) {
  const list = useRef<HTMLUListElement>(null);
  const pointer = useRef<{ id: string; pointerId: number; startX: number; startY: number; x: number; y: number } | null>(null);
  const suppressClick = useRef(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [marker, setMarker] = useState<Marker>();

  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const visible = useMemo(() => ({ ...layout, nodes: visibleNodes(layout.nodes, collapsed) }), [layout, collapsed]);

  function toggle(id: string) {
    const next = new Set(collapsed);
    if (next.has(id)) next.delete(id);
    else {
      next.add(id);
      let parent = layout.byId.get(selectedId ?? "")?.parentId;
      while (parent && parent !== id) parent = layout.byId.get(parent)?.parentId;
      if (parent === id) select(id);
    }
    setCollapsed(next);
  }

  useImperativeHandle(ref, () => ({ focusRow }));
  const live = useLatest({ layout: visible, select, insert, move });

  function focusRow(id: string) {
    const next = new Set(collapsed);
    let parent = layout.byId.get(id)?.parentId;
    while (parent) {
      next.delete(parent);
      parent = layout.byId.get(parent)?.parentId;
    }
    if (next.size !== collapsed.size) flushSync(() => setCollapsed(next));
    const row = list.current?.querySelector<HTMLElement>(`li[data-row-id="${CSS.escape(id)}"]`);
    (row?.querySelector<HTMLElement>(".outline-row-keys") ?? row?.querySelector<HTMLElement>(":scope > button:first-child"))?.focus();
  }

  function runRowKey(key: string, shift: boolean, alt: boolean, id: string) {
    const { layout, select, insert, move } = live.current;
    const index = layout.nodes.findIndex(item => item.id === id);
    const node = layout.nodes[index];
    const arrow = key === "ArrowUp" || key === "ArrowDown";
    if (!node || (alt && (!arrow || shift)) || (shift && key !== "Tab") || (!arrow && key !== "Tab" && key !== "Enter")) return false;
    if (arrow && !alt) {
      const next = layout.nodes[index + (key === "ArrowUp" ? -1 : 1)];
      if (next) {
        flushSync(() => select(next.id));
        focusRow(next.id);
      }
      return true;
    }
    if (key === "Enter") {
      insert(); // A new sibling right below; F2 or typing renames.
      return true;
    }
    if (node.parentId === null) return true;
    // Subtrees follow their node because the layout is built from parentId.
    const siblings = layout.nodes.filter(item => item.parentId === node.parentId);
    const at = siblings.indexOf(node);
    if (alt) {
      const up = key === "ArrowUp";
      if (up ? at === 0 : at === siblings.length - 1) return true;
      const beforeId = up ? siblings[at - 1].id : siblings[at + 2]?.id ?? null;
      flushSync(() => move(id, { parentId: node.parentId!, side: node.direction, beforeId }));
    } else if (shift) {
      const parent = layout.byId.get(node.parentId)!;
      if (parent.parentId === null) return true;
      const nextSibling = layout.nodes.slice(index + 1).find(item => item.parentId === parent.parentId);
      flushSync(() => move(id, { parentId: parent.parentId!, side: parent.direction, beforeId: nextSibling?.id ?? null }));
    } else {
      // Indent under the previous sibling, not the deepest row above, so the subtree shifts by one level.
      const sibling = siblings[at - 1];
      if (!sibling) return true;
      flushSync(() => move(id, { parentId: sibling.id, side: sibling.direction, beforeId: null }));
    }
    focusRow(id);
    return true;
  }

  function handleRowKey(event: ReactKeyboardEvent<HTMLElement>, id: string) {
    if (isComposing(event) || event.metaKey || event.ctrlKey) return;
    if (!runRowKey(event.key, event.shiftKey, event.altKey, id)) return;
    event.preventDefault();
    event.stopPropagation();
  }

  function cancel() {
    pointer.current = null;
    setDragId(null);
    setMarker(undefined);
  }

  useEffect(() => {
    if (!dragId) return;
    const scroll = list.current?.closest<HTMLElement>(".editor-outline-pane");
    if (!scroll) return;
    function escape(event: KeyboardEvent) { if (event.key === "Escape") cancel(); }
    window.addEventListener("keydown", escape);
    const timer = window.setInterval(() => {
      const p = pointer.current;
      if (!p || !list.current) return;
      const rect = scroll.getBoundingClientRect();
      if (p.x < rect.left || p.x > rect.right || p.y < rect.top || p.y > rect.bottom) return;
      const delta = p.y < rect.top + 24 ? -10 : p.y > rect.bottom - 24 ? 10 : 0;
      if (!delta) return;
      const previous = scroll.scrollTop;
      scroll.scrollTop += delta;
      if (previous !== scroll.scrollTop) setMarker(dropAt(list.current, visible, p.id, p.x, p.y)?.marker);
    }, 32);
    return () => { window.clearInterval(timer); window.removeEventListener("keydown", escape); };
  }, [dragId, visible]);

  function track(event: PointerEvent<HTMLUListElement>) {
    const p = pointer.current;
    if (!p || event.pointerId !== p.pointerId) return;
    p.x = event.clientX;
    p.y = event.clientY;
    if (!suppressClick.current && Math.hypot(p.x - p.startX, p.y - p.startY) < 5) return;
    suppressClick.current = true;
    setDragId(p.id);
    setMarker(dropAt(event.currentTarget, visible, p.id, p.x, p.y)?.marker);
  }

  return <Tooltip.Provider delayDuration={250}><aside className="editor-outline" aria-label="문서 개요">
    {layout.nodes.some(n => n.status) && <TaskSearch layout={layout} select={id => { flushSync(() => select(id)); focusRow(id); }} />}
    <ul ref={list} onPointerMove={track} onPointerCancel={cancel} onLostPointerCapture={cancel}
      onPointerUp={event => {
        const p = pointer.current;
        if (!p || p.pointerId !== event.pointerId) return;
        const drop = suppressClick.current && dropAt(event.currentTarget, visible, p.id, event.clientX, event.clientY);
        cancel();
        // A jittery click that crossed the drag threshold but dropped nowhere stays a click.
        suppressClick.current = Boolean(drop && drop.target);
        if (drop && drop.target) move(p.id, drop.target);
      }}>
      {visible.nodes.map(node => <li key={node.id} data-row-id={node.id}
        data-drop={marker?.rowId === node.id ? marker.placement : undefined}
        data-dragging={dragId === node.id} style={{ paddingLeft: Math.min(node.depth, 7) * 13 }}>
        <Button type="button" variant="ghost" disabled={disabled}
          onKeyDown={event => handleRowKey(event, node.id)} aria-pressed={node.id === selectedId}
          title={node.title} onPointerDown={event => {
            if (event.button !== 0 || !event.isPrimary) return;
            suppressClick.current = false;
            if (!node.parentId) return;
            pointer.current = { id: node.id, pointerId: event.pointerId, startX: event.clientX,
              startY: event.clientY, x: event.clientX, y: event.clientY };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onClick={event => {
            if (event.detail && suppressClick.current) return;
            // WebKit doesn't focus a button on mouse click; focus the row's key input explicitly.
            flushSync(() => select(node.id));
            focusRow(node.id);
          }}
          onDoubleClick={() => { if (!suppressClick.current) edit(node.id); }}>
          <TopicIcon node={node} /><span className="editor-outline-label" style={{ color: node.color }}><TopicTitle title={node.title} /></span><ChildProgress node={node} />
        </Button>
        {node.subtreeDepth > 0 && <button type="button" className="outline-branch-toggle"
          disabled={disabled} aria-expanded={!collapsed.has(node.id)}
          aria-label={`${node.title} 하위 항목 ${collapsed.has(node.id) ? "펼치기" : "접기"}`}
          onClick={() => toggle(node.id)}>
          {collapsed.has(node.id) ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
        </button>}
        {node.id === selectedId && <textarea rows={1} aria-label={node.title} disabled={disabled}
          className="outline-row-keys" data-key-proxy="idle"
          {...inspectorInput(seed => edit(node.id, seed))}
          onKeyDown={event => handleRowKey(event, node.id)} />}
        <OutlineNoteAction node={node} disabled={disabled} openNote={openNote} />
      </li>)}
    </ul>
  </aside></Tooltip.Provider>;
}

function TaskSearch({ layout, select }: Pick<Props, "layout" | "select">) {
  const [open, setOpen] = useState(false);
  return <Disclosure className="task-search" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>작업 조회 <ProgressRing scope="전체 작업" total={layout.nodes.filter(n => n.status).length} done={layout.nodes.filter(n => n.status === "done").length} /></summary>
    {open && <TaskResults layout={layout} select={select} />}
  </Disclosure>;
}

function TaskResults({ layout, select }: Pick<Props, "layout" | "select">) {
  const [scope, setScope] = useState(layout.nodes.find(n => n.parentId === null && n.taskTotal)?.id ?? layout.nodes[0].id);
  const [filter, setFilter] = useState<TaskStatus | "open" | "all">("open");
  const root = layout.byId.get(scope) ?? layout.nodes[0];
  const start = layout.nodes.indexOf(root);
  const tasks = [];
  for (let i = start; i < layout.nodes.length; i++) {
    const node = layout.nodes[i];
    if (i > start && node.depth <= root.depth) break;
    if (node.status && (filter === "all" || (filter === "open" ? node.status !== "done" : node.status === filter))) tasks.push(node);
  }
  return <>
    <label>범위 <Select value={root.id} onChange={e => setScope(e.target.value)}>
      {layout.nodes.filter(n => n.taskTotal || n.id === root.id).map(n => <option key={n.id} value={n.id}>{n.title}</option>)}
    </Select></label>
    <label>상태 <Select value={filter} onChange={e => setFilter(e.target.value as typeof filter)}>
      <option value="open">미완료</option><option value="all">모든 작업</option>
      {Object.entries(statusLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </Select></label>
    <p><ProgressRing scope="범위 내 작업" done={root.taskDone} total={root.taskTotal} /> 검색 결과 {tasks.length}개</p>
    {tasks.map(n => <button type="button" key={n.id} onClick={() => select(n.id)}>{statusLabels[n.status!]} · {n.title}</button>)}
  </>;
}
