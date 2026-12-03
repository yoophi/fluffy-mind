import { ArrowDownRight, ListTree, NotebookText, Pencil, Plus, Trash2, X } from "lucide-react";
import { Button } from "@yoophi/ui/components/button";
import { CollapsibleResizablePanels } from "@yoophi/ui/components/collapsible-resizable-panels";
import { isTauri } from "@tauri-apps/api/core";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@yoophi/ui/components/resizable";
import type { NoteMode } from "./note-panel";
import { lazy, Suspense, useEffect, useState } from "react";
import { MindMapCanvas, type MindMap } from "../../../entities/mind-map";
import { useEditor } from "../../../features/edit-map";
import "./editor-page.css";

const NotePanel = lazy(() => import("./note-panel"));

export function EditorPage({ initialMap = null }: { initialMap?: MindMap | null }) {
  const editor = useEditor(initialMap);
  const root = editor.layout.nodes[0];
  const fileName = editor.path?.split(/[/\\]/).pop();

  const [notePanel, setNotePanel] = useState<{ id: string; generation: number; mode: NoteMode } | null>(null);
  const showNote = notePanel?.generation === editor.openGeneration && notePanel.id === editor.selected.id;

  function openNote(id: string, mode: NoteMode) {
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
    if (event.isComposing || (event.target instanceof HTMLElement && event.target.closest("input, textarea, [contenteditable]"))) return;
    const { key, metaKey, ctrlKey, altKey, shiftKey } = event;
    if (editor.pending) return;

    if (metaKey || ctrlKey) {
      if (isTauri()) return;
      switch (key.toLowerCase()) {
        case "o": event.preventDefault(); editor.open(); break;
        case "s": event.preventDefault(); editor.save(); break;
      }
    } else if (key === "Enter" && (altKey || shiftKey)) {
      event.preventDefault();
      editor.insert(!altKey);
    } else if (key === "F2") {
      event.preventDefault();
      editor.edit(editor.selected.id);
    } else if (key === "Delete" || key === "Backspace") {
      event.preventDefault();
      editor.remove();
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
          <Button type="button" variant="ghost" size="icon" className="editor-delete" disabled={editor.selected.parentId === null || editor.pending} onClick={editor.remove} aria-label="Delete topic" title="Delete topic"><Trash2 size={16} /></Button>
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
            <aside className="editor-outline" aria-label="Document outline">
              <ul>
                {editor.layout.nodes.map((node) => (
                  <li key={node.id} style={{ paddingLeft: Math.min(node.depth, 7) * 13 }}>
                    <Button type="button" variant="ghost" disabled={editor.pending} aria-pressed={node.id === editor.selected.id} data-branch={node.branch} title={node.title} onClick={() => selectOutline(node.id)} onDoubleClick={() => editor.edit(node.id)}>
                      <span className="editor-outline-label">{node.title}</span>
                    </Button>
                    <button className="outline-note-action" type="button" disabled={editor.pending}
                      aria-label={`${node.note ? "노트 보기" : "노트 추가"}: ${node.title}`}
                      onClick={() => openNote(node.id, node.note ? "view" : "edit")}>
                      {node.note ? <NotebookText size={14} /> : <Plus size={14} />}
                    </button>
                  </li>
                ))}
              </ul>
            </aside>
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
                  <Suspense fallback={null}><NotePanel node={editor.selected} mode={notePanel.mode}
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
                    initialLayout={editor.openedFile?.layout}
                    snapshot={editor.canvasSnapshot}
                    layout={editor.layout}
                    selectedId={editor.selected.id}
                    editingId={editor.editingId}
                    disabled={editor.pending}
                    onOpenNote={id => openNote(id, "view")}
                    onSelect={id => {
                      if (id !== editor.selected.id) { editor.commitNote(); setNotePanel(null); }
                      editor.select(id);
                    }}
                    onEdit={editor.edit}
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
