export type BranchSide = "left" | "right";
/** Where a moved subtree lands: under `parentId`, before `beforeId` (null appends). `side` matters only under the root. */
export type MoveTarget = { parentId: string; side: BranchSide; beforeId: string | null };

export const statusLabels = { todo: "대기", doing: "진행 중", blocked: "차단", done: "완료" } as const;
export type TaskStatus = keyof typeof statusLabels;
export type ChangeStatus = (id: string, status?: TaskStatus) => void;

export type MapNode = {
  id: string;
  parentId: string | null;
  title: string;
  status?: TaskStatus;
  note?: string;
  color?: string;
  fontSize?: number;
  photo?: string;
  rootPosition?: { x: number; y: number };
  side?: BranchSide;
};

export type MindMap = {
  version: 1;
  title?: string;
  rootId: string;
  nodes: MapNode[];
};

export const maxNodes = 1_000;
export const maxDepth = 64;
export const maxTitleLength = 160;

const lineBreaksAndControls = /[\p{Cc}\u2028\u2029]+/gu;

export function documentTitle(map: MindMap): string {
  const title = map.title ?? map.nodes.find(node => node.id === map.rootId)?.title;
  return title?.replace(lineBreaksAndControls, " ").trim() || "Untitled map";
}

export function withDocumentTitle(map: MindMap, title: string | null): MindMap {
  const value = title?.trim() || undefined;
  if (value === map.title) return map;
  if (value && (Array.from(value).length > maxTitleLength || value.match(lineBreaksAndControls))) {
    throw new Error("Document title must be a single line of 1–160 characters.");
  }
  return { ...map, title: value };
}

export function newMap(): MindMap {
  const id = crypto.randomUUID();
  return { version: 1, rootId: id, nodes: [{ id, parentId: null, title: "Untitled map" }] };
}

export function demoMap(): MindMap {
  return {
    version: 1,
    rootId: "launch",
    nodes: [
      { id: "launch", parentId: null, title: "Product launch" },
      { id: "strategy", parentId: "launch", title: "Strategy" },
      { id: "audience", parentId: "strategy", title: "Target audience" },
      { id: "success", parentId: "strategy", title: "Success metrics" },
      { id: "creative", parentId: "launch", title: "Creative", side: "left" },
      { id: "story", parentId: "creative", title: "Launch story" },
      { id: "delivery", parentId: "launch", title: "Delivery" },
      { id: "timeline", parentId: "delivery", title: "Timeline" },
      { id: "channels", parentId: "delivery", title: "Channels" },
    ],
  };
}

export function indexNodes(map: MindMap) {
  const byId = new Map<string, MapNode>();
  const children = new Map<string, MapNode[]>();

  for (const node of map.nodes) {
    byId.set(node.id, node);
    if (node.parentId === null) continue;
    const siblings = children.get(node.parentId) ?? [];
    if (siblings.length === 0) children.set(node.parentId, siblings);
    siblings.push(node);
  }
  return { byId, children };
}
