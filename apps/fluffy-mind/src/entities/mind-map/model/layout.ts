import type { SavedLayout } from "../api/documents";
import { indexNodes, maxDepth, type BranchSide, type MapNode, type MindMap } from "./document";

export type NodeSize = { width: number; height: number };
const defaultSize = { width: 100, height: 32 };
const branchGap = 42;
const siblingGap = 14;

export type PlacedNode = MapNode & NodeSize & {
  depth: number;
  subtreeDepth: number;
  taskTotal: number;
  taskDone: number;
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

export function layoutMap(map: MindMap, sizes?: ReadonlyMap<string, NodeSize>, saved?: SavedLayout | null, original?: MapLayout): MapLayout {
  const { byId, children } = indexNodes(map);
  const nodes: PlacedNode[] = [];
  const subtreeHeights = new Map<string, number>();

  function build(node: MapNode, depth: number, branch: number, direction: BranchSide): PlacedNode {
    const item = { ...node, ...(sizes?.get(node.id) ?? defaultSize), depth, branch, direction, taskTotal: node.status ? 1 : 0, taskDone: node.status === "done" ? 1 : 0, subtreeDepth: 0, x: 0, y: 0 };
    nodes.push(item);
    placed.set(node.id, item);
    let childrenHeight = 0;
    (children.get(node.id) ?? []).forEach((child, index) => {
      const sub = build(child, depth + 1, depth === 0 ? index : branch, depth === 0 ? child.side ?? "right" : direction);
      item.taskTotal += sub.taskTotal;
      item.taskDone += sub.taskDone;
      item.subtreeDepth = Math.max(item.subtreeDepth, sub.subtreeDepth + 1);
      childrenHeight += subtreeHeights.get(child.id)! + (index ? siblingGap : 0);
    });
    subtreeHeights.set(node.id, Math.max(item.height, childrenHeight));
    return item;
  }

  const roots = [byId.get(map.rootId)!, ...map.nodes.filter(node => node.parentId === null && node.id !== map.rootId)];
  const placed = new Map<string, PlacedNode>();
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
  for (const rootNode of roots) {
    const start = nodes.length;
    const root = build(rootNode, 0, 0, "right");
    const tree = nodes.slice(start);
    const branches = children.get(root.id) ?? [];
    for (const side of ["left", "right"] as const) {
      position(root, branches.filter(node => (node.side ?? "right") === side), side);
    }
    const treeIds = new Set(tree.map(node => node.id));
    if (saved?.engine === "branch-underline-v1" && saved.boxes) {
      // A side is a separate subtree of the root. Keep its saved positions when its
      // measured labels still fit. Otherwise keep the collision-free automatic layout.
      for (const side of ["left", "right"] as const) {
        const group = tree.filter(node => node.depth > 0 && node.direction === side);
        const previous = original?.nodes.filter(node => treeIds.has(node.id) && node.depth > 0 && node.direction === side);
        if (previous && (previous.length !== group.length || group.some((node, i) =>
          node.id !== previous[i].id || node.parentId !== previous[i].parentId || node.title !== previous[i].title))) continue;
        const rootBox = saved.boxes[root.id];
        if (!rootBox || !Number.isFinite(rootBox.x) || !Number.isFinite(rootBox.y)) continue;
        const compatible = [root, ...group].every(node => {
          const box = saved.boxes[node.id];
          return box && [box.x, box.y, box.width, box.height].every(Number.isFinite)
            && box.width > 0 && box.height > 0 && Math.abs(box.x) < 1e8 && Math.abs(box.y) < 1e8
            && Math.abs(node.width - box.width) <= 1 && Math.abs(node.height - box.height) <= 1;
        });
        if (!compatible) continue;
        const rects = [root, ...group].map(node => saved.boxes[node.id]);
        const overlaps = rects.some((a, index) => rects.slice(index + 1).some(b =>
          a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height));
        if (overlaps || group.some(node => {
          const box = saved.boxes[node.id];
          return side === "left" ? box.x + box.width > rootBox.x : box.x < rootBox.x + rootBox.width;
        })) continue;
        for (const node of group) {
          node.x = saved.boxes[node.id].x - rootBox.x;
          node.y = saved.boxes[node.id].y - rootBox.y;
        }
      }
    }
    if (rootNode.rootPosition) {
      for (const item of tree) {
        item.x += rootNode.rootPosition.x;
        item.y += rootNode.rootPosition.y;
      }
    }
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
