import type { BranchSide, MoveTarget } from "../model/document";
import { canMoveTo, type MapLayout, type PlacedNode } from "../model/layout";

export type DropTarget =
  | { kind: "parent" | "invalid"; id: string; side: BranchSide }
  | ({ kind: "sibling"; x: number; y: number; width: number } & MoveTarget);

/**
 * Where a dragged topic would land at map point (mapX, mapY): inside the topic under the
 * pointer, or between its own siblings with the insertion line's position.
 */
export function findDrop(layout: MapLayout, node: PlacedNode, mapX: number, mapY: number): DropTarget {
  const parent = layout.byId.get(node.parentId!)!;
  const target = layout.nodes.find((candidate) =>
    candidate.id !== node.id &&
    mapX >= candidate.x && mapX <= candidate.x + candidate.width &&
    mapY >= candidate.y + 7 && mapY <= candidate.y + candidate.height - 7,
  );
  if (target) {
    const side = mapX < target.x + target.width / 2 ? "left" : "right";
    return { kind: canMoveTo(layout, node, target) ? "parent" : "invalid", id: target.id, side };
  }

  const parentId = node.parentId!;
  const rootBranch = parent.parentId === null;
  const side = mapX < parent.x + parent.width / 2 ? "left" : "right";
  const direction = rootBranch ? side : node.direction;
  const siblings = layout.nodes.filter((candidate) =>
    candidate.id !== node.id && candidate.parentId === parentId && candidate.direction === direction,
  );
  const nextIndex = siblings.findIndex((candidate) => mapY < candidate.y + candidate.height / 2);
  const before = siblings[nextIndex];
  const after = siblings[nextIndex === -1 ? siblings.length - 1 : nextIndex - 1];
  return {
    kind: "sibling",
    parentId,
    side: direction,
    beforeId: before?.id ?? null,
    x: (before ?? after)?.x ?? (direction === node.direction ? node.x : 2 * parent.x + parent.width - node.x - node.width),
    width: (before ?? after ?? node).width,
    y: before && after ? (before.y + after.y + after.height) / 2
      : before ? before.y - 10
      : after ? after.y + after.height + 10
      : node.y + node.height / 2,
  };
}
