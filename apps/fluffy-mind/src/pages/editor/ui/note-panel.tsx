import { lazy, Suspense } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { X } from "lucide-react";
import { Button } from "@yoophi/ui/components/button";
import type { MapNode } from "../../../entities/mind-map/model/document";

export type NoteMode = "view" | "edit";

const MarkdownEditor = lazy(() => import("./markdown-note-editor"));

export default function NotePanel({ node, mode, setMode, close, change, commit }: {
  node: MapNode; mode: NoteMode; setMode: (mode: NoteMode) => void;
  close: () => void; change: (value: string) => void; commit: () => void;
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
      <Button type="button" variant="ghost" size="icon-sm" aria-label="노트 닫기" onClick={close}><X size={16} /></Button>
    </header>
    <h2 className="note-topic">{node.title}</h2>
    <div id="note-body" role="tabpanel" aria-labelledby={"note-tab-" + mode}>
      {mode === "edit"
        ? <Suspense fallback={null}><MarkdownEditor key={node.id} initial={node.note ?? ""} onChange={change} onCommit={commit} /></Suspense>
        : <article className="note-preview"><ReactMarkdown remarkPlugins={[remarkGfm]}
            components={{ a: ({ children, href }) => <a href={href} target="_blank" rel="noreferrer">{children}</a> }}
          >{node.note ?? ""}</ReactMarkdown></article>}
    </div>
  </aside>;
}
