import { lazy, Suspense } from "react";
import NotePreview from "./note-preview";
import type { MapNode } from "../../../entities/mind-map";

export type NoteMode = "view" | "edit";

const MarkdownEditor = lazy(() => import("./markdown-note-editor"));

export default function NotePanel({ node, mode, setMode, change, commit, focusRequest }: {
  node: MapNode; mode: NoteMode; setMode: (mode: NoteMode) => void;
  change: (value: string) => void; commit: () => void; focusRequest?: number;
}) {
  const modes = [["view", "노트 보기"], ["edit", "편집"]] as const;
  return <aside className="note-sidebar" aria-label="Note">
    <header className="note-toolbar">
      <div role="tablist" aria-label="노트 모드" onKeyDown={event => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        const next = mode === "edit" ? "view" : "edit";
        setMode(next);
        document.getElementById("note-tab-" + next)?.focus();
      }}>
        {modes.map(([value, label]) => <button type="button" key={value} role="tab"
          id={"note-tab-" + value} aria-selected={mode === value} aria-controls="note-body"
          tabIndex={mode === value ? 0 : -1} onClick={() => setMode(value)}>{label}</button>)}
      </div>
    </header>
    <div id="note-body" role="tabpanel" aria-labelledby={"note-tab-" + mode}>
      {mode === "edit"
        ? <Suspense fallback={null}><MarkdownEditor key={node.id} initial={node.note ?? ""} onChange={change} onCommit={commit} focusRequest={focusRequest} /></Suspense>
        : <NotePreview note={node.note ?? ""} />}
    </div>
  </aside>;
}
