import { maxDepth, maxNodes, type MindMap, type MoveTarget } from "./document";
import { canMoveTo, layoutMap, type MapLayout, type PlacedNode } from "./layout";

// Pure tree edits. Each returns the next map, or null when the edit does not apply.

/**
 * Moves a subtree. Without `anySide`, siblings are counted only on the target's
 * side of the root, as the canvas shows them; the outline lists both sides together.
 */
export function moveNode(map: MindMap, layout: MapLayout, id: string, { parentId, side, beforeId }: MoveTarget, anySide = false): MindMap | null {
  const node = layout.byId.get(id);
  const parent = layout.byId.get(parentId);
  if (!node || !parent || !canMoveTo(layout, node, parent)) return null;

  const rootBranch = parent.parentId === null;
  const direction = rootBranch ? side : parent.direction;
  const siblings = layout.nodes.filter(candidate =>
    candidate.parentId === parentId && (anySide || candidate.direction === direction));
  const currentIndex = siblings.findIndex(candidate => candidate.id === id);
  if (currentIndex >= 0 && node.direction === direction && (siblings[currentIndex + 1]?.id ?? null) === beforeId) return null;

  const nodes = map.nodes.filter(candidate => candidate.id !== id);
  const lastSibling = siblings.filter(candidate => candidate.id !== id).pop();
  const insertAt = beforeId !== null
    ? nodes.findIndex(candidate => candidate.id === beforeId)
    : lastSibling ? nodes.findIndex(candidate => candidate.id === lastSibling.id) + 1 : nodes.length;
  if (insertAt < 0) return null;

  nodes.splice(insertAt, 0, {
    id,
    parentId,
    title: node.title,
    note: node.note,
    color: node.color,
    fontSize: node.fontSize,
    photo: node.photo,
    status: node.status,
    side: rootBranch && direction === "left" ? "left" : undefined,
  });
  return { ...map, nodes };
}

/** Adds "New topic" right below `selected` as a sibling, or as its last child. */
export function insertNode(map: MindMap, selected: PlacedNode, sibling: boolean, id: string): MindMap | null {
  if (map.nodes.length >= maxNodes) return null;
  const parent = sibling ? selected.parentId : selected.id;
  if (parent === null || (!sibling && selected.depth >= maxDepth)) return null;
  const nodes = [...map.nodes];
  // Siblings follow array order: a new sibling goes right below the selection, a new child last.
  nodes.splice(sibling ? nodes.findIndex(node => node.id === selected.id) + 1 : nodes.length, 0, {
    id,
    parentId: parent,
    title: "New topic",
    side: sibling && selected.depth === 1 && selected.direction === "left" ? "left" : undefined,
  });
  return { ...map, nodes };
}

/** The node and all of its descendants. Relies on the layout listing parents before children. */
export function subtreeIds(layout: MapLayout, id: string) {
  const ids = new Set([id]);
  for (const node of layout.nodes) {
    if (node.parentId !== null && ids.has(node.parentId)) ids.add(node.id);
  }
  return ids;
}

export function removeNodes(map: MindMap, ids: Set<string>): MindMap {
  return { ...map, nodes: map.nodes.filter(node => !ids.has(node.id)) };
}

function escapeMarkdownTitle(title: string) {
  // CommonMark lets us escape every ASCII punctuation character, including list markers and entities.
  return title.replace(/[!-/:-@\x5b-\x60{-~]/g, "\\$&");
}

/** The map as a Markdown outline: the root as a heading, every other topic as a nested list item. */
export function toMarkdownOutline(map: MindMap) {
  const lines = layoutMap(map).nodes.map(node => {
    const indent = "  ".repeat(Math.max(0, node.depth - 1));
    const title = escapeMarkdownTitle(node.title);
    if (!node.depth) return "# " + title.replace(/\n/g, " ") + "\n";
    return indent + "- " + title.replace(/\n/g, "  \n" + indent + "  ");
  });
  return lines.join("\n") + "\n";
}
