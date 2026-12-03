import { useEffect, useRef } from "react";
import { EditorView, minimalSetup } from "codemirror";
import { markdown } from "@codemirror/lang-markdown";
import { defaultHighlightStyle, syntaxHighlighting } from "@codemirror/language";

export default function MarkdownEditor({ initial, onChange, onCommit, focusRequest }: {
  initial: string; onChange: (value: string) => void; onCommit: () => void;
  /** Changing this number moves keyboard focus into the editor. */
  focusRequest?: number;
}) {
  const host = useRef<HTMLDivElement>(null);
  const syncing = useRef(false);
  const editor = useRef<EditorView | null>(null);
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
          if (!syncing.current && update.docChanged) callbacks.current.onChange(update.state.doc.toString());
        }),
        EditorView.domEventHandlers({ blur: () => { callbacks.current.onCommit(); } }),
      ],
    });
    editor.current = view;
    view.focus();
    return () => { editor.current = null; view.destroy(); };
  }, []);
  useEffect(() => { if (focusRequest) editor.current?.focus(); }, [focusRequest]);
  useEffect(() => {
    const view = editor.current;
    if (view && view.state.doc.toString() !== initial) {
      syncing.current = true;
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: initial } });
      syncing.current = false;
    }
  }, [initial]);
  return <div className="note-editor" ref={host} />;
}
