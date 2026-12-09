// Layout nodes are in preorder, so a hidden parent is always visited first.
export function visibleNodes<T extends { id: string; parentId: string | null }>(
  nodes: T[], collapsed: ReadonlySet<string>,
): T[] {
  if (!collapsed.size) return nodes;
  const hidden = new Set<string>();
  return nodes.filter(node => {
    if (node.parentId === null || (!collapsed.has(node.parentId) && !hidden.has(node.parentId))) return true;
    hidden.add(node.id);
    return false;
  });
}
