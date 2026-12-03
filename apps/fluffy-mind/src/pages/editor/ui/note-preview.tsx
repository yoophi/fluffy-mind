import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

export default function NotePreview({ note, interactive = true }: { note: string; interactive?: boolean }) {
  return <article className="note-preview">
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={{
      a: ({ children, href }) => interactive
        ? <a href={href} target="_blank" rel="noreferrer">{children}</a>
        : <span>{children}</span>,
    }}>{note}</ReactMarkdown>
  </article>;
}
