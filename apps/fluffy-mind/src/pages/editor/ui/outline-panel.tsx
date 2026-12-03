import { NotebookText, Plus } from "lucide-react";
import * as Tooltip from "@radix-ui/react-tooltip";
import { Button } from "@yoophi/ui/components/button";
import { lazy, Suspense, useEffect, useImperativeHandle, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent, type Ref } from "react";
import { flushSync } from "react-dom";
import { canMoveTo, type MapLayout, type MapNode, type MoveTarget } from "../../../entities/mind-map";
import { isComposing, titleKeyAction, useKeyProxy, useLatest } from "../../../shared/key-proxy";

type Props = {
  layout: MapLayout;
  selectedId: string;
  disabled: boolean;
  select: (id: string) => void;
  editingId: string | null;
  edit: (id: string) => void;
  insert: () => void;
  rename: (id: string, title: string) => void;
  cancelEdit: () => void;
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

export function OutlinePanel({ layout, selectedId, disabled, select, editingId, edit, insert, rename, cancelEdit, openNote, move, ref }: Props) {
  const list = useRef<HTMLUListElement>(null);
  const pointer = useRef<{ id: string; pointerId: number; startX: number; startY: number; x: number; y: number } | null>(null);
  const suppressClick = useRef(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [marker, setMarker] = useState<Marker>();

  const finishingEdit = useRef(false);
  const keys = useKeyProxy({ selectedId, focus: focusRow, save: rename });
  useImperativeHandle(ref, () => ({ focusRow }));
  const live = useLatest({ layout, select, insert, move });

  function focusRow(id: string) {
    const row = list.current?.querySelector<HTMLElement>(`li[data-row-id="${CSS.escape(id)}"]`);
    (row?.querySelector<HTMLElement>(".outline-row-keys") ?? row?.querySelector<HTMLElement>(":scope > button:first-child"))?.focus();
  }

  // Keys that move or reshape the outline; while typing they save the title first.
  const isMoveKey = (event: ReactKeyboardEvent) => !event.metaKey && !event.ctrlKey &&
    ((event.key === "ArrowUp" || event.key === "ArrowDown") && !event.shiftKey || event.key === "Tab" && !event.altKey);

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

  // After a title is saved: a move key runs its row action, and Cmd/Ctrl+Enter opens the note editor.
  function afterTitleKey(event: ReactKeyboardEvent, action: string, id: string) {
    if (action === "move") runRowKey(event.key, event.shiftKey, event.altKey, id);
    else if (action === "save" && (event.metaKey || event.ctrlKey)) openNote(id, "edit");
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
        suppressClick.current = Boolean(drop && drop.target);
        if (drop && drop.target) move(p.id, drop.target);
      }}>
      {layout.nodes.map(node => <li key={node.id} data-row-id={node.id}
        data-drop={marker?.rowId === node.id ? marker.placement : undefined}
        data-dragging={dragId === node.id} style={{ paddingLeft: Math.min(node.depth, 7) * 13 }}>
        {editingId === node.id ? <textarea autoFocus className="outline-title-input"
          aria-label="아웃라인 제목" defaultValue={node.title}
          onFocus={event => { finishingEdit.current = false; event.currentTarget.select(); }}
          onBlur={event => { if (!finishingEdit.current) rename(node.id, event.currentTarget.value); }}
          onKeyDown={event => {
            const action = titleKeyAction(event, isMoveKey(event));
            if (!action) return;
            event.preventDefault();
            event.stopPropagation();
            finishingEdit.current = true;
            const value = event.currentTarget.value;
            flushSync(() => { if (action === "cancel") cancelEdit(); else rename(node.id, value); });
            focusRow(node.id);
            afterTitleKey(event, action, node.id);
          }} /> : <><Button type="button" variant="ghost" disabled={disabled}
          style={keys.typing === node.id ? { display: "none" } : undefined}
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
          <span className="editor-outline-label">{node.title}</span>
        </Button>
        {node.id === selectedId && <textarea rows={1} aria-label={node.title} disabled={disabled}
          className={keys.typing === node.id ? "outline-row-keys outline-title-input" : "outline-row-keys"}
          data-key-proxy={keys.typing === node.id ? "typing" : "idle"}
          onInput={() => keys.setTyping(node.id)}
          onFocus={keys.onFocus} onBlur={event => keys.onBlur(event, node.id)}
          onKeyDown={event => {
            if (keys.typing !== node.id) return handleRowKey(event, node.id);
            const action = titleKeyAction(event, isMoveKey(event));
            if (!action) return;
            event.preventDefault();
            event.stopPropagation();
            const input = event.currentTarget;
            flushSync(() => keys.finish(input, node.id, action !== "cancel"));
            afterTitleKey(event, action, node.id);
          }} />}</>}
        <OutlineNoteAction node={node} disabled={disabled} openNote={openNote} />
      </li>)}
    </ul>
  </aside></Tooltip.Provider>;
}
