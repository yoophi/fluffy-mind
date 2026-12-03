import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY } from "d3-force";
import type { MapLayout, NodeSize, PlacedNode } from "./layout";

export function treeRadius(depth: number) {
  return depth === 0 ? 30 : depth === 1 ? 22 : 16;
}

export function animateNodeTree(
  source: MapLayout, sizes: ReadonlyMap<string, NodeSize>, previous: MapLayout | null,
  onFrame: (frame: MapLayout) => void,
) {
  const nodes = source.nodes.map(node => {
    const size = sizes.get(node.id) ?? node;
    const start = previous?.byId.get(node.id);
    return { ...node, fx: null as number | null, fy: null as number | null, width: size.width, height: size.height,
      x: start ? start.x + start.width / 2 : node.x + node.width / 2,
      y: start ? start.y + treeRadius(start.depth) : node.y + node.height / 2 };
  });
  const links = nodes.flatMap(node => node.parentId === null ? [] : [{ source: node.parentId, target: node.id }]);
  const simulation = forceSimulation(nodes)
    .alphaDecay(0.065)
    .force("link", forceLink<PlacedNode, typeof links[number]>(links).id(node => node.id).distance(100).strength(0.6))
    .force("charge", forceManyBody<PlacedNode>().strength(node => node.depth === 0 ? -1500 : node.depth === 1 ? -800 : -400))
    .force("collision", forceCollide<PlacedNode>().radius(node => Math.hypot(node.width / 2, node.height - treeRadius(node.depth)) + 6))
    .force("x", forceX().strength(0.03))
    .force("y", forceY().strength(0.03))
    .stop();

  function publish() {
    const placed = nodes.map(node => ({
      ...node, x: node.x - node.width / 2, y: node.y - treeRadius(node.depth),
    }));
    const minX = Math.min(...placed.map(node => node.x));
    const minY = Math.min(...placed.map(node => node.y));
    onFrame({ nodes: placed, byId: new Map(placed.map(node => [node.id, node])), minX, minY,
      width: Math.max(...placed.map(node => node.x + node.width)) - minX,
      height: Math.max(...placed.map(node => node.y + node.height)) - minY });
  }

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const byId = new Map(nodes.map(node => [node.id, node]));
  if (reducedMotion) {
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
