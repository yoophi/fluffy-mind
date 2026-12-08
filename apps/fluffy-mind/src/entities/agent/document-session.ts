/** Which agent session belongs to which document, so reopening a document continues its conversation. */
export type DocumentSession = { agent: string; session: string };

const key = "fluffy-mind.agent-sessions";
type Store = Pick<Storage, "getItem" | "setItem">;

function read(store: Store): Record<string, DocumentSession> {
  try {
    const value = JSON.parse(store.getItem(key) ?? "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

/** The session last used for the document at `path` (its canonical path). */
export function documentSession(path: string, store: Store = localStorage): DocumentSession | null {
  const found = read(store)[path];
  return typeof found?.agent === "string" && typeof found.session === "string" ? found : null;
}

/** Binds the document to a session, replacing an earlier one. */
export function bindDocumentSession(path: string, session: DocumentSession, store: Store = localStorage) {
  store.setItem(key, JSON.stringify({ ...read(store), [path]: session }));
}
