import { Button, DocumentBar, IconButton, StatusBar, Toolbar } from "@yoophi/app-kit-react";
import { ArrowDownRight, FolderOpen, History, ListTree, Pencil, Plus, Save, Settings, Trash2, X } from "lucide-react";
import { isTauri } from "@tauri-apps/api/core";
import { CollapsibleResizablePanels, ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@yoophi/app-kit-react/panels";
import type { NoteMode } from "./note-panel";
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { layoutMap, MindMapCanvas, type CanvasView, type MindMap } from "../../../entities/mind-map";
import { AgentBar, AgentChat, useMentions } from "@yoophi/workbench-agent-chat/ui";
import { sessionNotePattern, useDocumentAgent } from "../../../features/agent-chat";
import { DraftDialogs } from "../../../features/drafts";
import { HistoryDialog } from "../../../features/history";
import { useEditor } from "../../../features/edit-map";
import { OutlinePanel, type OutlineHandle } from "./outline-panel";
import "./editor-page.css";

import { NodeInspector } from "./node-inspector";
import { SettingsDialog } from "./settings-dialog";

const ignore = () => {};
const NotePreview = lazy(() => import("./note-preview"));

/** An earlier version, drawn like the editor's canvas but read-only. */
function VersionView({ version }: { version: MindMap }) {
  const layout = useMemo(() => layoutMap(version), [version]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [fit, setFit] = useState<{ mode: "fit_view" }>();
  useEffect(() => setFit({ mode: "fit_view" }), []);
  const note = chosen && layout.byId.get(chosen)?.note;
  return <>
    <MindMapCanvas layout={layout} viewportCommand={fit} selectedId={chosen} readOnly onOpenNote={setChosen} onSelect={setChosen} onDeselect={() => setChosen(null)} onEdit={ignore} onMove={ignore} />
    {note && <p className="history-detail">{note}</p>}
  </>;
}

export function EditorPage({ initialMap = null, initialView }: { initialMap?: MindMap | null; initialView?: CanvasView }) {
  const editor = useEditor(initialMap);
  const agent = useDocumentAgent(editor.path, editor.openGeneration);
  // The topic selected in the outline or on the canvas is attached to the next message.
  const { mentions, detach } = useMentions(editor.selectedId ? [{ id: editor.selected.id, title: editor.selected.title }] : []);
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
              autoFocus data-document-title aria-label="문서 제목" defaultValue={editor.title}
              placeholder="루트 토픽 제목 사용" onFocus={event => event.currentTarget.select()}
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
                aria-label={`문서 이름 바꾸기: ${editor.title}`} onClick={() => setRenamingDocument(true)}>
                <span>{editor.title}</span><Pencil size={13} aria-hidden="true" />
              </button>
            </h1>
          )}
          <p role="status" title={fileName}>{editor.pending ? "파일 선택 대기 중…" : editor.dirty ? "저장하지 않은 변경 있음" : fileName ?? "저장 전 문서"}</p>
        </div>
        <Toolbar className="editor-node-actions" aria-label="문서 및 토픽 동작">
          <Button type="button" variant="outline" disabled={editor.pending} onClick={editor.open}><FolderOpen size={16} /> 열기</Button>
          <Button type="button" disabled={editor.pending} onClick={editor.save}><Save size={16} /> 저장</Button>
          {isTauri() && <IconButton disabled={editor.pending} onClick={() => { editor.commitNote(); void editor.versions.show(); }} aria-label="편집 히스토리" title="편집 히스토리"><History size={16} /></IconButton>}
          <span className="editor-action-divider" />
          <Button type="button" variant="outline" disabled={!editor.canAddChild || editor.pending} onClick={() => editor.insert(false)} title="하위 토픽 추가 (Option+Enter)"><Plus size={17} /> 하위 토픽</Button>
          <Button type="button" variant="outline" disabled={!editor.canAddSibling || editor.pending} onClick={() => editor.insert(true)} title="형제 토픽 추가 (Shift+Enter)"><ArrowDownRight size={16} /> 형제 토픽</Button>
          <span className="editor-action-divider" />
          <IconButton disabled={editor.pending || !editor.selectedId} onClick={() => editor.edit(editor.selected.id)} aria-label="토픽 이름 바꾸기" title="토픽 이름 바꾸기 (F2)"><Pencil size={16} /></IconButton>
          <IconButton className="editor-delete" disabled={editor.selected.parentId === null || editor.pending} onClick={() => void editor.remove()} aria-label="토픽 삭제" title="토픽 삭제"><Trash2 size={16} /></IconButton>
        </Toolbar>
      </DocumentBar>
      {editor.error && (
        <div className="editor-error" role="alert">
          <span>{editor.error}</span>
          <IconButton type="button" aria-label="오류 닫기" onClick={editor.clearError}><X size={17} /></IconButton>
        </div>
      )}
      <CollapsibleResizablePanels
        className="editor-workspace"
        leftPanel={{
          id: "outline",
          keepMounted: true,
          title: <span className="editor-outline-heading"><ListTree size={16} aria-hidden="true" /> 개요 <span>{editor.map.nodes.length}</span></span>,
          defaultSize: "20%",
          minSize: "160px",
          maxSize: "340px",
          contentClassName: "editor-outline-pane",
          content: (
            <OutlinePanel key={editor.openGeneration} ref={outline} layout={editor.layout} selectedId={editor.selectedId}
              disabled={editor.pending} select={selectOutline} edit={editor.edit} insert={() => editor.insert(true)} openNote={openNote}
              move={(id, target) => editor.move(id, target, "outline")} />
          ),
        }}
        rightPanel={{
          id: "canvas",
          title: "캔버스",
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
                  <AgentChat agent={agent} intro={sessionNotePattern} mentions={mentions} detach={detach}
                    toolsUnavailable="이 에이전트는 맵을 고칠 수 없습니다." placeholder="이 맵에 대해 무엇이든 물어보세요"
                    answer={text => <Suspense fallback={null}><NotePreview note={text} /></Suspense>} />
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
      <StatusBar start={`토픽 ${editor.map.nodes.length}개`} end={<AgentBar agent={agent} ring menuEnd={close => (
        <button type="button" className="agent-menu-settings" onClick={() => { close(); setSettings(true); }}>
          <Settings size={15} aria-hidden="true" /><span>설정…</span><kbd>⌘,</kbd>
        </button>
      )} />} />
      <DraftDialogs drafts={editor.drafts} />
      <HistoryDialog history={editor.versions} locked={editor.pending}
        render={(version) => <VersionView version={version} />} restore={editor.restoreVersion} saveShareCopy={editor.saveShareCopy} />
      <SettingsDialog open={settings} close={() => setSettings(false)} agent={agent} />
    </main>
  );
}
