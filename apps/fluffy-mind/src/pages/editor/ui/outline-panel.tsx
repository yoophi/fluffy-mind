import { NotebookText, Plus } from "lucide-react";
import * as Tooltip from "@radix-ui/react-tooltip";
import { Button } from "@yoophi/ui/components/button";
import { lazy, Suspense, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent } from "react";
import { flushSync } from "react-dom";
import { canMoveTo, type MapLayout, type PlacedNode } from "../../../entities/mind-map/model/layout";
import type { BranchSide, MapNode } from "../../../entities/mind-map/model/document";

type Props = {
  layout: MapLayout;
  selectedId: string;
  disabled: boolean;
  select: (id: string) => void;
  editingId: string | null;
  edit: (id: string) => void;
  rename: (id: string, title: string) => void;
  cancelEdit: () => void;
  openNote: (id: string, mode: "edit" | "view") => void;
  move: (id: string, parentId: string, side: BranchSide, beforeId: string | null) => void;
};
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
  return { marker: { rowId: markerId, placement } as Marker, parentId: parent.id, side, beforeId };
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

export function OutlinePanel({ layout, selectedId, disabled, select, editingId, edit, rename, cancelEdit, openNote, move }: Props) {
  const list = useRef<HTMLUListElement>(null);
  const pointer = useRef<{ id: string; pointerId: number; startX: number; startY: number; x: number; y: number } | null>(null);
  const suppressClick = useRef(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [marker, setMarker] = useState<Marker>();

  const finishingEdit = useRef(false);

  function focusRow(id: string) {
    list.current?.querySelector<HTMLButtonElement>(`li[data-row-id="${CSS.escape(id)}"] > button:first-child`)?.focus();
  }

  function handleRowKey(event: ReactKeyboardEvent<HTMLButtonElement>, node: PlacedNode, index: number) {
    if (event.nativeEvent.isComposing || event.metaKey || event.ctrlKey) return;
    const arrow = event.key === "ArrowUp" || event.key === "ArrowDown";
    if (event.altKey && (!arrow || event.shiftKey)) return;
    if (event.shiftKey && event.key !== "Tab") return;
    if (!arrow && event.key !== "Tab" && event.key !== "Enter") return;
    event.preventDefault();
    event.stopPropagation();
    if (arrow && !event.altKey) {
      const next = layout.nodes[index + (event.key === "ArrowUp" ? -1 : 1)];
      if (next) {
        select(next.id);
        focusRow(next.id);
      }
      return;
    }
    if (event.key === "Enter") return edit(node.id);
    if (node.parentId === null) return;
    // Subtrees follow their node because the layout is built from parentId.
    const siblings = layout.nodes.filter(item => item.parentId === node.parentId);
    const at = siblings.indexOf(node);
    if (event.altKey) {
      const up = event.key === "ArrowUp";
      if (up ? at === 0 : at === siblings.length - 1) return;
      const beforeId = up ? siblings[at - 1].id : siblings[at + 2]?.id ?? null;
      flushSync(() => move(node.id, node.parentId!, node.direction, beforeId));
    } else if (event.shiftKey) {
      const parent = layout.byId.get(node.parentId)!;
      if (parent.parentId === null) return;
      const nextSibling = layout.nodes.slice(index + 1).find(item => item.parentId === parent.parentId);
      flushSync(() => move(node.id, parent.parentId!, parent.direction, nextSibling?.id ?? null));
    } else {
      // Indent under the previous sibling, not the deepest row above, so the subtree shifts by one level.
      const sibling = siblings[at - 1];
      if (!sibling) return;
      flushSync(() => move(node.id, sibling.id, sibling.direction, null));
    }
    focusRow(node.id);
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
      if (previous !== scroll.scrollTop) setMarker(dropAt(list.current, layout, p.id, p.x, p.y)?.marker);
    }, 32);
    return () => { window.clearInterval(timer); window.removeEventListener("keydown", escape); };
  }, [dragId, layout]);

  function track(event: PointerEvent<HTMLUListElement>) {
    const p = pointer.current;
    if (!p || event.pointerId !== p.pointerId) return;
    p.x = event.clientX;
    p.y = event.clientY;
    if (!suppressClick.current && Math.hypot(p.x - p.startX, p.y - p.startY) < 5) return;
    suppressClick.current = true;
    setDragId(p.id);
    setMarker(dropAt(event.currentTarget, layout, p.id, p.x, p.y)?.marker);
  }

  return <Tooltip.Provider delayDuration={250}><aside className="editor-outline" aria-label="Document outline">
    <ul ref={list} onPointerMove={track} onPointerCancel={cancel} onLostPointerCapture={cancel}
      onPointerUp={event => {
        const p = pointer.current;
        if (!p || p.pointerId !== event.pointerId) return;
        const drop = suppressClick.current && dropAt(event.currentTarget, layout, p.id, event.clientX, event.clientY);
        cancel();
        // A jittery click that crossed the drag threshold but dropped nowhere stays a click.
        suppressClick.current = Boolean(drop && drop.parentId);
        if (drop && drop.parentId) move(p.id, drop.parentId, drop.side!, drop.beforeId ?? null);
      }}>
      {layout.nodes.map((node, index) => <li key={node.id} data-row-id={node.id}
        data-drop={marker?.rowId === node.id ? marker.placement : undefined}
        data-dragging={dragId === node.id} style={{ paddingLeft: Math.min(node.depth, 7) * 13 }}>
        {editingId === node.id ? <textarea autoFocus className="outline-title-input"
          aria-label="아웃라인 제목" defaultValue={node.title}
          onFocus={event => { finishingEdit.current = false; event.currentTarget.select(); }}
          onBlur={event => { if (!finishingEdit.current) rename(node.id, event.currentTarget.value); }}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
            if (event.key !== "Escape" && (event.key !== "Enter" || event.shiftKey)) return;
            event.preventDefault();
            event.stopPropagation();
            finishingEdit.current = true;
            const value = event.currentTarget.value;
            flushSync(() => { if (event.key === "Escape") cancelEdit(); else rename(node.id, value); });
            focusRow(node.id);
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) openNote(node.id, "edit");
          }} /> : <Button type="button" variant="ghost" disabled={disabled}
          onKeyDown={event => handleRowKey(event, node, index)} aria-pressed={node.id === selectedId}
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
            // WebKit doesn't focus a button on mouse click. Keep row shortcuts active.
            event.currentTarget.focus({ preventScroll: true });
            select(node.id);
          }}
          onDoubleClick={() => { if (!suppressClick.current) edit(node.id); }}>
          <span className="editor-outline-label">{node.title}</span>
        </Button>}
        <OutlineNoteAction node={node} disabled={disabled} openNote={openNote} />
      </li>)}
    </ul>
  </aside></Tooltip.Provider>;
}
