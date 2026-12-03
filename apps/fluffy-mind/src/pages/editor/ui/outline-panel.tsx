import { NotebookText, Plus } from "lucide-react";
import { Button } from "@yoophi/ui/components/button";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { canMoveTo, type MapLayout } from "../../../entities/mind-map/model/layout";
import type { BranchSide } from "../../../entities/mind-map/model/document";

type Props = {
  layout: MapLayout;
  selectedId: string;
  disabled: boolean;
  select: (id: string) => void;
  edit: (id: string) => void;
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

export function OutlinePanel({ layout, selectedId, disabled, select, edit, openNote, move }: Props) {
  const list = useRef<HTMLUListElement>(null);
  const pointer = useRef<{ id: string; pointerId: number; startX: number; startY: number; x: number; y: number } | null>(null);
  const suppressClick = useRef(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [marker, setMarker] = useState<Marker>();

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

  return <aside className="editor-outline" aria-label="Document outline">
    <ul ref={list} onPointerMove={track} onPointerCancel={cancel} onLostPointerCapture={cancel}
      onPointerUp={event => {
        const p = pointer.current;
        if (!p || p.pointerId !== event.pointerId) return;
        const drop = suppressClick.current && dropAt(event.currentTarget, layout, p.id, event.clientX, event.clientY);
        cancel();
        if (drop && drop.parentId) move(p.id, drop.parentId, drop.side!, drop.beforeId ?? null);
      }}>
      {layout.nodes.map(node => <li key={node.id} data-row-id={node.id}
        data-drop={marker?.rowId === node.id ? marker.placement : undefined}
        data-dragging={dragId === node.id} style={{ paddingLeft: Math.min(node.depth, 7) * 13 }}>
        <Button type="button" variant="ghost" disabled={disabled} aria-pressed={node.id === selectedId}
          title={node.title} onPointerDown={event => {
            if (event.button !== 0 || !event.isPrimary) return;
            suppressClick.current = false;
            if (!node.parentId) return;
            pointer.current = { id: node.id, pointerId: event.pointerId, startX: event.clientX,
              startY: event.clientY, x: event.clientX, y: event.clientY };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onClick={event => { if (!event.detail || !suppressClick.current) select(node.id); }}
          onDoubleClick={() => { if (!suppressClick.current) edit(node.id); }}>
          <span className="editor-outline-label">{node.title}</span>
        </Button>
        <button className="outline-note-action" type="button" disabled={disabled} data-has-note={Boolean(node.note)}
          aria-label={`${node.note ? "노트 보기" : "노트 추가"}: ${node.title}`}
          onClick={() => openNote(node.id, node.note ? "view" : "edit")}>
          {node.note ? <NotebookText size={14} /> : <Plus size={14} />}
        </button>
      </li>)}
    </ul>
  </aside>;
}
