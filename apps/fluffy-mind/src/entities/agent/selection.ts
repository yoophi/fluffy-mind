/** The agent and model the user picked. Shared by every window through localStorage. */
export type Selection = { agent: string; model: string };

const key = "fluffy-mind.agent-selection";

export function loadSelection(): Selection {
  try {
    const { agent, model } = JSON.parse(localStorage.getItem(key) ?? "{}");
    return { agent: typeof agent === "string" ? agent : "", model: typeof model === "string" ? model : "" };
  } catch {
    return { agent: "", model: "" };
  }
}

export function saveSelection(selection: Selection) {
  localStorage.setItem(key, JSON.stringify(selection));
}
