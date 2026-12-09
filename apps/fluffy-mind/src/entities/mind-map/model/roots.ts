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
