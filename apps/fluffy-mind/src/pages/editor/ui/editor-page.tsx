import { ArrowDownRight, ListTree, Pencil, Plus, Trash2, X } from "lucide-react";
import { Button } from "@yoophi/ui/components/button";
import { CollapsibleResizablePanels } from "@yoophi/ui/components/collapsible-resizable-panels";
import { isTauri } from "@tauri-apps/api/core";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@yoophi/ui/components/resizable";
import type { NoteMode } from "./note-panel";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { MindMapCanvas, type CanvasView, type MindMap } from "../../../entities/mind-map";
import { useEditor, type EditSurface } from "../../../features/edit-map";
import { OutlinePanel, type OutlineHandle } from "./outline-panel";
import "./editor-page.css";

const NotePanel = lazy(() => import("./note-panel"));

export function EditorPage({ initialMap = null, initialView }: { initialMap?: MindMap | null; initialView?: CanvasView }) {
  const editor = useEditor(initialMap);
  const root = editor.layout.nodes[0];
  const fileName = editor.path?.split(/[/\\]/).pop();

  const [notePanel, setNotePanel] = useState<{ id: string; generation: number; mode: NoteMode } | null>(null);
  const [noteFocus, setNoteFocus] = useState(0);
  const outline = useRef<OutlineHandle>(null);
  const showNote = notePanel?.generation === editor.openGeneration && notePanel.id === editor.selected.id;

  function openNote(id: string, mode: NoteMode) {
    if (showNote && notePanel.id === id && notePanel.mode === "edit" && mode === "edit") {
      setNoteFocus(request => request + 1);
      return;
    }
    editor.commitNote();
    editor.select(id);
    setNotePanel({ id, mode, generation: editor.openGeneration });
  }

  function selectOutline(id: string) {
    if (editor.layout.byId.get(id)?.note) openNote(id, "view");
    else {
      editor.commitNote();
      setNotePanel(null);
      editor.select(id);
    }
  }

  function onKeyboard(event: KeyboardEvent) {
    if (!isTauri() && (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "n") {
      event.preventDefault();
      if (!event.repeat && !editor.pending) editor.create();
      return;
    }
    if (event.isComposing || (event.target instanceof HTMLElement && event.target.closest("input, textarea:not([data-key-proxy=idle]), [contenteditable]"))) return;
    const { key, metaKey, ctrlKey, altKey, shiftKey } = event;
    // Keys pressed in the outline add or rename there instead of on the canvas.
    const surface: EditSurface = event.target instanceof Element && event.target.closest(".editor-outline") ? "outline" : "canvas";
    if (editor.pending) return;

    if (metaKey || ctrlKey) {
      if (key === "Enter" && !shiftKey && !altKey) {
        event.preventDefault();
        const row = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-row-id]") : null;
        openNote(row?.dataset.rowId ?? editor.selected.id, "edit");
        return;
      }
      if (isTauri()) return;
      switch (key.toLowerCase()) {
        case "o": event.preventDefault(); editor.open(); break;
        case "s": event.preventDefault(); editor.save(); break;
      }
    } else if (key === "Enter" && (altKey || shiftKey)) {
      event.preventDefault();
      editor.insert(!altKey, surface);
    } else if (key === "F2") {
      event.preventDefault();
      editor.edit(editor.selected.id, surface);
    } else if (key === "Delete" || key === "Backspace") {
      event.preventDefault();
      void editor.remove();
    }
  }

  useEffect(() => {
    window.addEventListener("keydown", onKeyboard);
    return () => window.removeEventListener("keydown", onKeyboard);
  });

  return (
    <main className="editor">
      <div className="editor-document-bar">
        <div className="editor-document-title">
          <h1 title={root.title}>{root.title}</h1>
          <p role="status" title={fileName}>{editor.pending ? "Waiting for file selection…" : editor.dirty ? "Unsaved changes" : fileName ?? "Local document"}</p>
        </div>
        <div className="editor-node-actions" role="group" aria-label="Topic actions">
          <Button type="button" variant="outline" disabled={!editor.canAddChild || editor.pending} onClick={() => editor.insert(false)} title="Add child (Option+Enter)"><Plus size={17} /> Child</Button>
          <Button type="button" variant="outline" disabled={!editor.canAddSibling || editor.pending} onClick={() => editor.insert(true)} title="Add sibling (Shift+Enter)"><ArrowDownRight size={16} /> Sibling</Button>
          <span className="editor-action-divider" />
          <Button type="button" variant="ghost" size="icon" disabled={editor.pending} onClick={() => editor.edit(editor.selected.id)} aria-label="Rename topic" title="Rename topic (F2)"><Pencil size={16} /></Button>
          <Button type="button" variant="ghost" size="icon" className="editor-delete" disabled={editor.selected.parentId === null || editor.pending} onClick={() => void editor.remove()} aria-label="Delete topic" title="Delete topic"><Trash2 size={16} /></Button>
        </div>
      </div>
      {editor.error && (
        <div className="editor-error" role="alert">
          <span>{editor.error}</span>
          <Button type="button" variant="ghost" size="icon-sm" aria-label="Dismiss error" onClick={editor.clearError}><X size={17} /></Button>
        </div>
      )}
      <CollapsibleResizablePanels
        className="editor-workspace flex-1"
        leftPanel={{
          id: "outline",
          title: <span className="editor-outline-heading"><ListTree size={16} aria-hidden="true" /> Outline <span>{editor.map.nodes.length}</span></span>,
          defaultSize: "20%",
          minSize: "160px",
          maxSize: "340px",
          contentClassName: "editor-outline-pane p-0",
          content: (
            <OutlinePanel key={editor.openGeneration} ref={outline} layout={editor.layout} selectedId={editor.selected.id}
              disabled={editor.pending} select={selectOutline} edit={id => editor.edit(id, "outline")} insert={() => editor.insert(true, "outline")} openNote={openNote}
              editingId={editor.editing?.surface === "outline" ? editor.editing.id : null}
              rename={editor.rename} cancelEdit={editor.cancelEdit}
              move={(id, parent, side, before) => editor.move(id, parent, side, before, "outline")} />
          ),
        }}
        rightPanel={{
          id: "canvas",
          title: "Canvas",
          showTitle: false,
          defaultSize: "80%",
          minSize: "420px",
          contentClassName: "flex overflow-hidden p-0",
          content: (
            <ResizablePanelGroup orientation="horizontal" className="editor-inner-panels">
              {showNote && <ResizablePanel id="note" defaultSize="32%" minSize="175px" maxSize="65%">
                <div className="note-panel-frame" inert={editor.pending || undefined}>
                  <Suspense fallback={null}><NotePanel node={editor.selected} mode={notePanel.mode} focusRequest={noteFocus}
                    setMode={mode => openNote(editor.selected.id, mode)}
                    close={() => { editor.commitNote(); setNotePanel(null); }}
                    change={text => editor.changeNote(editor.selected.id, text)} commit={editor.commitNote} /></Suspense>
                </div>
              </ResizablePanel>}
              {showNote && <ResizableHandle aria-label="노트 너비" />}
              <ResizablePanel id="map-surface" minSize="200px">
                <div className="canvas-panel-frame">
                  <MindMapCanvas
                    key={editor.openGeneration}
                    initialView={editor.openGeneration === 0 ? initialView : undefined}
                    initialLayout={editor.openedFile?.layout}
                    snapshot={editor.canvasSnapshot}
                    layout={editor.layout}
                    selectedId={editor.selected.id}
                    editingId={editor.editing?.surface === "canvas" ? editor.editing.id : null}
                    disabled={editor.pending}
                    onOpenNote={id => openNote(id, "view")}
                    onSelect={(id, view) => {
                      if (id !== editor.selected.id) { editor.commitNote(); setNotePanel(null); }
                      if (view !== "node_graph") return editor.select(id);
                      // The node graph hands keyboard control to the outline row's key input; the mind map keeps it on the topic.
                      flushSync(() => editor.select(id));
                      outline.current?.focusRow(id);
                    }}
                    onEdit={editor.edit}
                    onInsert={editor.insert}
                    onRename={editor.rename}
                    onCancelEdit={editor.cancelEdit}
                    onMove={editor.move}
                  />
                </div>
              </ResizablePanel>
            </ResizablePanelGroup>
          ),
        }}
      />
    </main>
  );
}
