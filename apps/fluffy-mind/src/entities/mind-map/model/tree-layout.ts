import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY } from "d3-force";
import type { MapLayout, NodeSize, PlacedNode } from "./layout";

export function treeRadius(depth: number) {
  return depth === 0 ? 30 : depth === 1 ? 22 : 16;
}

function animateTree(
  source: PlacedNode[], sizes: ReadonlyMap<string, NodeSize>, previous: MapLayout | null,
  onFrame: (nodes: PlacedNode[]) => void,
) {
  const root = source[0];
  const previousRoot = previous?.byId.get(root.id);
  const detached = previousRoot != null && previousRoot.parentId !== null && source.every(node =>
    node === root || previous?.byId.get(node.id)?.parentId === node.parentId);
  const centerShiftX = previousRoot ? ((sizes.get(root.id)?.width ?? root.width) - previousRoot.width) / 2 : 0;
  const centerShiftY = previousRoot ? treeRadius(0) - treeRadius(previousRoot.depth) : 0;
  const nodes = source.map(node => {
    const size = sizes.get(node.id) ?? node;
    const start = previous?.byId.get(node.id);
    return { ...node, fx: node === root ? root.x + size.width / 2 : null, fy: node === root ? root.y + treeRadius(0) : null, width: size.width, height: size.height,
      x: start ? start.x + start.width / 2 + root.x - (previousRoot?.x ?? root.x) + centerShiftX : node.x + node.width / 2,
      y: start ? start.y + treeRadius(start.depth) + root.y - (previousRoot?.y ?? root.y) + centerShiftY : node.y + node.height / 2 };
  });
  const links = nodes.flatMap(node => node.parentId === null ? [] : [{ source: node.parentId, target: node.id }]);
  const simulation = forceSimulation(nodes)
    .alphaDecay(0.065)
    .force("link", forceLink<PlacedNode, typeof links[number]>(links).id(node => node.id).distance(100).strength(0.6))
    .force("charge", forceManyBody<PlacedNode>().strength(node => node.depth === 0 ? -1500 : node.depth === 1 ? -800 : -400))
    .force("collision", forceCollide<PlacedNode>().radius(node => Math.hypot(node.width / 2, node.height - treeRadius(node.depth)) + 6))
    .force("x", forceX(root.x).strength(0.03))
    .force("y", forceY(root.y).strength(0.03))
    .stop();

  function publish() {
    const placed = nodes.map(node => ({
      ...node, x: node.x - node.width / 2, y: node.y - treeRadius(node.depth),
    }));
    onFrame(placed);
  }

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const byId = new Map(nodes.map(node => [node.id, node]));
  // An unchanged tree can reuse its exact settled shape after another tree is
  // edited, or after this root is translated to a new anchor.
  const reuse = previousRoot?.parentId === null && source.every(node => {
    const old = previous?.byId.get(node.id);
    return old && old.parentId === node.parentId && old.depth === node.depth &&
      old.title === node.title && old.fontSize === node.fontSize && old.photo === node.photo &&
      (root.rootPosition || (old.width === (sizes.get(node.id) ?? node).width && old.height === (sizes.get(node.id) ?? node).height));
  });
  if (reuse || detached) {
    publish();
  } else if (reducedMotion) {
    simulation.tick(104);
    publish();
  } else {
    publish();
    simulation.on("tick", publish).restart();
  }
  return {
    move(id: string, x: number, y: number) {
      const node = byId.get(id);
      if (!node) return;
      node.fx = node.x = x;
      node.fy = node.y = y;
      if (reducedMotion) publish();
      else simulation.alphaTarget(0.3).restart();
    },
    release(id: string) {
      const node = byId.get(id);
      if (!node) return;
      node.fx = node.fy = null;
      simulation.alphaTarget(0);
      if (reducedMotion) {
        simulation.alpha(0.3).tick(104);
        publish();
      }
    },
    stop() { simulation.stop(); },
  };
}

export function placedLayout(nodes: PlacedNode[]): MapLayout {
  const minX = Math.min(...nodes.map(n => n.x)), minY = Math.min(...nodes.map(n => n.y));
  return { nodes, byId: new Map(nodes.map(n => [n.id, n])), minX, minY,
    width: Math.max(...nodes.map(n => n.x + n.width)) - minX,
    height: Math.max(...nodes.map(n => n.y + n.height)) - minY };
}

export function animateNodeTree(source: MapLayout, sizes: ReadonlyMap<string, NodeSize>, previous: MapLayout | null,
  onFrame: (layout: MapLayout) => void) {
  const groups: PlacedNode[][] = [];
  for (const node of source.nodes) {
    if (node.parentId === null) groups.push([]);
    groups[groups.length - 1].push(node);
  }
  const frames = groups.slice();
  const controllers = new Map<string, ReturnType<typeof animateTree>>();
  const simulations = groups.map((nodes, index) => {
    const simulation = animateTree(nodes, sizes, previous, frame => {
      frames[index] = frame;
      onFrame(placedLayout(frames.flat()));
    });
    for (const node of nodes) controllers.set(node.id, simulation);
    return simulation;
  });
  return {
    move(id: string, x: number, y: number) { controllers.get(id)?.move(id, x, y); },
    release(id: string) { controllers.get(id)?.release(id); },
    stop() { simulations.forEach(simulation => simulation.stop()); },
  };
}
