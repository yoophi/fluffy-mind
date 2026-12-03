import { ArrowDownRight, ListTree, Pencil, Plus, Trash2, X } from "lucide-react";
import { Button } from "@yoophi/ui/components/button";
import { CollapsibleResizablePanels } from "@yoophi/ui/components/collapsible-resizable-panels";
import { isTauri } from "@tauri-apps/api/core";
import { useEffect } from "react";
import { MindMapCanvas, type MindMap } from "../../../entities/mind-map";
import { useEditor } from "../../../features/edit-map";
import "./editor-page.css";

export function EditorPage({ initialMap = null }: { initialMap?: MindMap | null }) {
  const editor = useEditor(initialMap);
  const root = editor.layout.nodes[0];
  const fileName = editor.path?.split(/[/\\]/).pop();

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
                    <Button type="button" variant="ghost" disabled={editor.pending} aria-pressed={node.id === editor.selected.id} data-branch={node.branch} title={node.title} onClick={() => editor.select(node.id)} onDoubleClick={() => editor.edit(node.id)}>
                      <span className="editor-outline-label">{node.title}</span>
                    </Button>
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
          minSize: "360px",
          contentClassName: "flex overflow-hidden p-0",
          content: (
            <MindMapCanvas
              key={editor.openGeneration}
              initialLayout={editor.openedFile?.layout}
              snapshot={editor.canvasSnapshot}
              layout={editor.layout}
              selectedId={editor.selected.id}
              editingId={editor.editingId}
              disabled={editor.pending}
              onSelect={editor.select}
              onEdit={editor.edit}
              onRename={editor.rename}
              onCancelEdit={editor.cancelEdit}
              onMove={editor.move}
            />
          ),
        }}
      />
    </main>
  );
}
