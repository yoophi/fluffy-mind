import { Button, DocumentBar, IconButton, Toolbar } from "@yoophi/app-kit-react";
import { ArrowDownRight, ListTree, Pencil, Plus, Trash2, X } from "lucide-react";
import { isTauri } from "@tauri-apps/api/core";
import { CollapsibleResizablePanels, ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@yoophi/app-kit-react/panels";
import type { NoteMode } from "./note-panel";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { MindMapCanvas, type CanvasView, type MindMap } from "../../../entities/mind-map";
import { AgentBar } from "./agent-bar";
import { AgentChat } from "./agent-chat";
import { useDocumentAgent } from "../../../features/agent-chat";
import { useEditor } from "../../../features/edit-map";
import { OutlinePanel, type OutlineHandle } from "./outline-panel";
import "./editor-page.css";

import { NodeInspector } from "./node-inspector";
import { SettingsDialog } from "./settings-dialog";

export function EditorPage({ initialMap = null, initialView }: { initialMap?: MindMap | null; initialView?: CanvasView }) {
  const editor = useEditor(initialMap);
  const agent = useDocumentAgent(editor.path, editor.openGeneration);
  const [settings, setSettings] = useState(false);
  const [renamingDocument, setRenamingDocument] = useState(false);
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

  function selectOutline(id: string | null) {
    editor.commitNote();
    setNotePanel(null);
    editor.select(id);
  }

  function onKeyboard(event: KeyboardEvent) {
    if ((event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.key === ",") {
      event.preventDefault();
      setSettings(true);
      return;
    }
    if (!isTauri() && (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "n") {
      event.preventDefault();
      if (!event.repeat && !editor.pending) editor.create();
      return;
    }
    if (event.isComposing || (event.target instanceof HTMLElement && event.target.closest("input, textarea:not([data-key-proxy=idle]), select, [contenteditable]"))) return;
    const { key, metaKey, ctrlKey, altKey, shiftKey } = event;
    if (event.defaultPrevented) return;
    if (key === "Escape" && editor.selectedId) { selectOutline(null); return; }
    if (editor.pending) return;

    if (metaKey || ctrlKey) {
      if (editor.selectedId && key === "Enter" && !shiftKey && !altKey) {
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
      editor.insert(!altKey);
    } else if (key === "F2" && editor.selectedId) {
      event.preventDefault();
      editor.edit(editor.selected.id);
    } else if (editor.selectedId && (key === "Delete" || key === "Backspace")) {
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
      <DocumentBar className="editor-document-bar">
        <div className="editor-document-title">
          {renamingDocument ? (
            <input
              autoFocus data-document-title aria-label="Document title" defaultValue={editor.title}
              placeholder="Use root topic title" onFocus={event => event.currentTarget.select()}
              onBlur={event => {
                editor.renameDocument(event.currentTarget.value);
                setRenamingDocument(false);
              }}
              onKeyDown={event => {
                if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
                if (event.key === "Escape") event.currentTarget.value = editor.title;
                else if (event.key !== "Enter") return;
                event.preventDefault();
                event.stopPropagation();
                event.currentTarget.blur();
              }}
            />
          ) : (
            <h1>
              <button type="button" disabled={editor.pending} title={editor.title}
                aria-label={`Rename document: ${editor.title}`} onClick={() => setRenamingDocument(true)}>
                <span>{editor.title}</span><Pencil size={13} aria-hidden="true" />
              </button>
            </h1>
          )}
          <p role="status" title={fileName}>{editor.pending ? "Waiting for file selection…" : editor.dirty ? "Unsaved changes" : fileName ?? "Local document"}</p>
        </div>
        <Toolbar className="editor-node-actions" aria-label="Topic actions">
          <Button type="button" variant="outline" disabled={!editor.canAddChild || editor.pending} onClick={() => editor.insert(false)} title="Add child (Option+Enter)"><Plus size={17} /> Child</Button>
          <Button type="button" variant="outline" disabled={!editor.canAddSibling || editor.pending} onClick={() => editor.insert(true)} title="Add sibling (Shift+Enter)"><ArrowDownRight size={16} /> Sibling</Button>
          <span className="editor-action-divider" />
          <IconButton disabled={editor.pending || !editor.selectedId} onClick={() => editor.edit(editor.selected.id)} aria-label="Rename topic" title="Rename topic (F2)"><Pencil size={16} /></IconButton>
          <IconButton className="editor-delete" disabled={editor.selected.parentId === null || editor.pending} onClick={() => void editor.remove()} aria-label="Delete topic" title="Delete topic"><Trash2 size={16} /></IconButton>
        </Toolbar>
      </DocumentBar>
      {editor.error && (
        <div className="editor-error" role="alert">
          <span>{editor.error}</span>
          <IconButton type="button" aria-label="Dismiss error" onClick={editor.clearError}><X size={17} /></IconButton>
        </div>
      )}
      <CollapsibleResizablePanels
        className="editor-workspace"
        leftPanel={{
          id: "outline",
          keepMounted: true,
          title: <span className="editor-outline-heading"><ListTree size={16} aria-hidden="true" /> Outline <span>{editor.map.nodes.length}</span></span>,
          defaultSize: "20%",
          minSize: "160px",
          maxSize: "340px",
          contentClassName: "editor-outline-pane",
          content: <>
            <OutlinePanel key={editor.openGeneration} ref={outline} layout={editor.layout} selectedId={editor.selectedId}
              disabled={editor.pending} select={selectOutline} edit={editor.edit} insert={() => editor.insert(true)} openNote={openNote}
              move={(id, target) => editor.move(id, target, "outline")} />
            <AgentBar agent={agent} openSettings={() => setSettings(true)} />
          </>,
        }}
        rightPanel={{
          id: "canvas",
          title: "Canvas",
          showTitle: false,
          defaultSize: "80%",
          minSize: "420px",
          contentClassName: "editor-canvas-pane",
          content: (
            <ResizablePanelGroup orientation="horizontal" className="editor-inner-panels">
              <ResizablePanel id="map-surface" minSize="200px">
                <div className="canvas-panel-frame">
                  <MindMapCanvas
                    key={editor.openGeneration}
                    initialView={editor.openGeneration === 0 ? initialView : undefined}
                    viewportCommand={editor.viewportCommand}
                    initialLayout={editor.openedFile?.layout}
                    snapshot={editor.canvasSnapshot}
                    layout={editor.layout}
                    selectedId={editor.selectedId}
                    onDeselect={() => selectOutline(null)}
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
                    onRootAction={editor.rootAction}
                    onAttachRoot={editor.attachRoot}
                    onMove={editor.move}
                  />
                  <AgentChat agent={agent} selected={editor.selectedId ? { id: editor.selected.id, title: editor.selected.title } : null} />
                </div>
              </ResizablePanel>
              {editor.selectedId && <ResizableHandle aria-label="인스펙터 너비" />}
              {editor.selectedId && <ResizablePanel id="inspector" defaultSize="30%" minSize="210px" maxSize="50%">
                <NodeInspector editor={editor} noteMode={showNote ? notePanel.mode : "view"} noteFocus={noteFocus}
                  focusTopic={() => outline.current?.focusRow(editor.selected.id)}
                  onNoteMode={mode => openNote(editor.selected.id, mode)} deselect={() => selectOutline(null)} />
              </ResizablePanel>}
            </ResizablePanelGroup>
          ),
        }}
      />
      <SettingsDialog open={settings} close={() => setSettings(false)} agent={agent} />
    </main>
  );
}
