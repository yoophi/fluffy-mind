import { useEffect, useRef } from "react";
import { EditorView, minimalSetup } from "codemirror";
import { markdown } from "@codemirror/lang-markdown";
import { defaultHighlightStyle, syntaxHighlighting } from "@codemirror/language";

export default function MarkdownEditor({ initial, onChange, onCommit }: {
  initial: string; onChange: (value: string) => void; onCommit: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const initialValue = useRef(initial);
  const callbacks = useRef({ onChange, onCommit });
  callbacks.current = { onChange, onCommit };
  useEffect(() => {
    const view = new EditorView({
      parent: host.current!,
      doc: initialValue.current,
      extensions: [
        minimalSetup, markdown(), syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({ "aria-label": "Markdown note", "aria-multiline": "true" }),
        EditorView.updateListener.of(update => {
          if (update.docChanged) callbacks.current.onChange(update.state.doc.toString());
        }),
        EditorView.domEventHandlers({ blur: () => { callbacks.current.onCommit(); } }),
      ],
    });
    view.focus();
    return () => view.destroy();
  }, []);
  return <div className="note-editor" ref={host} />;
}
