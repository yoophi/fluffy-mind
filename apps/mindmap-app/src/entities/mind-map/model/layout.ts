import { indexNodes, maxDepth, type BranchSide, type MapNode, type MindMap } from "./document";

export type NodeSize = { width: number; height: number };
const defaultSize = { width: 100, height: 32 };
const branchGap = 42;
const siblingGap = 14;

export type PlacedNode = MapNode & NodeSize & {
  depth: number;
  subtreeDepth: number;
  branch: number;
  direction: BranchSide;
  x: number;
  y: number;
};

export type MapLayout = {
  nodes: PlacedNode[];
  byId: Map<string, PlacedNode>;
  minX: number;
  minY: number;
  width: number;
  height: number;
};

export function layoutMap(map: MindMap, sizes?: ReadonlyMap<string, NodeSize>): MapLayout {
  const { byId, children } = indexNodes(map);
  const nodes: PlacedNode[] = [];
  const subtreeHeights = new Map<string, number>();

  function build(node: MapNode, depth: number, branch: number, direction: BranchSide): PlacedNode {
    const item = { ...node, ...(sizes?.get(node.id) ?? defaultSize), depth, branch, direction, subtreeDepth: 0, x: 0, y: 0 };
    nodes.push(item);
    let childrenHeight = 0;
    (children.get(node.id) ?? []).forEach((child, index) => {
      const sub = build(child, depth + 1, depth === 0 ? index : branch, depth === 0 ? child.side ?? "right" : direction);
      item.subtreeDepth = Math.max(item.subtreeDepth, sub.subtreeDepth + 1);
      childrenHeight += subtreeHeights.get(child.id)! + (index ? siblingGap : 0);
    });
    subtreeHeights.set(node.id, Math.max(item.height, childrenHeight));
    return item;
  }

  const root = build(byId.get(map.rootId)!, 0, 0, "right");
  const placed = new Map(nodes.map(node => [node.id, node]));
  function position(parent: PlacedNode, group: MapNode[], direction: BranchSide) {
    const height = group.reduce((sum, child) => sum + subtreeHeights.get(child.id)! + siblingGap, -siblingGap);
    let top = parent.y + (parent.height - height) / 2;
    for (const child of group) {
      const node = placed.get(child.id)!;
      const span = subtreeHeights.get(node.id)!;
      node.x = direction === "right" ? parent.x + parent.width + branchGap : parent.x - node.width - branchGap;
      node.y = top + (span - node.height) / 2;
      position(node, children.get(node.id) ?? [], direction);
      top += span + siblingGap;
    }
  }
  const branches = children.get(root.id) ?? [];
  for (const side of ["left", "right"] as const) {
    position(root, branches.filter(node => (node.side ?? "right") === side), side);
  }
  const minX = Math.min(...nodes.map(n => n.x));
  const minY = Math.min(...nodes.map(n => n.y));
  return { nodes, byId: placed, minX, minY,
    width: Math.max(...nodes.map(n => n.x + n.width)) - minX,
    height: Math.max(...nodes.map(n => n.y + n.height)) - minY };
}

export function canMoveTo(layout: MapLayout, node: PlacedNode, parent: PlacedNode) {
  if (node.parentId === null || parent.depth + 1 + node.subtreeDepth > maxDepth) return false;
  let current: PlacedNode | undefined = parent;
  while (current) {
    if (current.id === node.id) return false;
    current = current.parentId === null ? undefined : layout.byId.get(current.parentId);
  }
  return true;
}
