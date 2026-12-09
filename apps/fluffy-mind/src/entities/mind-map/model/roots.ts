import { indexNodes, maxDepth, maxNodes, type MapNode, type MindMap } from "./document.ts";

export type CanvasPoint = { x: number; y: number };

function position({ x, y }: CanvasPoint) {
  return { x: Math.round(x), y: Math.round(y) };
}

export function addRoot(map: MindMap, point: CanvasPoint): MindMap {
  if (map.nodes.length >= maxNodes) throw new Error("문서의 최대 노드 수에 도달했습니다.");
  return { ...map, nodes: [...map.nodes, {
    id: crypto.randomUUID(), parentId: null, title: "새 루트", rootPosition: position(point),
  }] };
}

export function placeRoot(map: MindMap, id: string, point: CanvasPoint): MindMap {
  return { ...map, nodes: map.nodes.map(node => node.id === id && node.parentId === null
    ? { ...node, rootPosition: position(point) } : node) };
}

export function reroot(map: MindMap, id: string, point: CanvasPoint): MindMap {
  const { byId } = indexNodes(map);
  let node = byId.get(id);
  if (!node?.parentId) return map;
  let oldRoot = id;
  let parentId: string | null = null;
  const changes = new Map<string, MapNode>();
  while (node) {
    changes.set(node.id, { ...node, parentId, side: undefined, rootPosition: parentId === null ? position(point) : undefined });
    oldRoot = node.id;
    parentId = node.id;
    node = node.parentId === null ? undefined : byId.get(node.parentId);
  }
  const nodes = map.nodes.map(original => {
    const changed = changes.get(original.id) ?? original;
    return changed.side && changed.parentId === oldRoot ? { ...changed, side: undefined } : changed;
  });
  const result = { ...map, rootId: map.rootId === oldRoot ? id : map.rootId, nodes };
  const { children } = indexNodes(result);
  const stack = [{ id, depth: 0 }];
  while (stack.length) {
    const current = stack.pop()!;
    if (current.depth > maxDepth) throw new Error("루트를 변경하면 최대 깊이 64를 초과합니다.");
    for (const child of children.get(current.id) ?? []) stack.push({ id: child.id, depth: current.depth + 1 });
  }
  return result;
}

export function detachNode(map: MindMap, id: string, point: CanvasPoint): MindMap {
  const { byId } = indexNodes(map);
  const detached = byId.get(id);
  if (!detached || detached.parentId === null) return map;

  // Only direct children of a root store their side. Deeper nodes inherit it.
  let branch = detached;
  let parent = byId.get(branch.parentId!)!;
  while (parent.parentId !== null) {
    branch = parent;
    parent = byId.get(parent.parentId)!;
  }
  return { ...map, nodes: map.nodes.map(node => {
    if (node.id === id) return { ...node, parentId: null, side: undefined, rootPosition: position(point) };
    if (node.parentId === id && branch.side === "left") return { ...node, side: "left" };
    return node;
  }) };
}

export function attachRoot(map: MindMap, id: string, targetId: string): MindMap {
  const { byId, children } = indexNodes(map);
  if (byId.get(id)?.parentId !== null) return map;
  let ancestor = byId.get(targetId);
  if (!ancestor) return map;
  let targetDepth = 0;
  while (ancestor.parentId !== null) {
    ancestor = byId.get(ancestor.parentId)!;
    targetDepth++;
  }
  if (ancestor.id === id) return map;
  const stack = [{ id, depth: targetDepth + 1 }];
  while (stack.length) {
    const current = stack.pop()!;
    if (current.depth > maxDepth) throw new Error("연결하면 최대 깊이 64를 초과합니다.");
    for (const child of children.get(current.id) ?? []) stack.push({ id: child.id, depth: current.depth + 1 });
  }
  return { ...map, rootId: map.rootId === id ? ancestor.id : map.rootId, nodes: map.nodes.map(node => {
    if (node.id === id) return { ...node, parentId: targetId, rootPosition: undefined };
    if (node.parentId === id && node.side) return { ...node, side: undefined };
    return node;
  }) };
}
