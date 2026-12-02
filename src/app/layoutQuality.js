/**
 * How good a layout is, by the numbers that the graph drawing literature uses
 * for it. All of them look at the positions of the nodes only: a link is a
 * straight line between its two nodes, whatever the library draws.
 *
 * The graph is `{ nodes: n, links: [[a, b], ...] }` with nodes 0..n-1, no
 * loops and no repeated links (see `simpleGraph`), and it is connected.
 * `positions` has `[x, y]` or `[x, y, z]` for every node.
 */

/**
 * Stress: how far the distances in the picture are from the distances in the
 * graph. The distance between two nodes of a graph is the number of links on
 * the shortest path between them; a layout without stress puts every two nodes
 * at a distance proportional to it.
 *
 * It is the stress of Kamada and Kawai with the usual weights (the error of a
 * pair is relative to its distance), for the scale of the picture that makes
 * it the smallest: a picture does not get better or worse when it is zoomed.
 * 0 is a perfect picture, and it is below 1.
 *
 * With r = (distance in the picture) / (distance in the graph) for every
 * pair, the best scale is sum(r) / sum(r²), and the stress at that scale is
 * 1 - sum(r)² / (pairs × sum(r²)): the mean of (scale × r - 1)².
 */
export function stress(graph, positions) {
  const n = graph.nodes;
  const hops = shortestPaths(graph);
  let sum = 0;
  let squares = 0;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const ratio = distance(positions[i], positions[j]) / hops[i * n + j];
      sum += ratio;
      squares += ratio * ratio;
    }
  }
  const pairs = n * (n - 1) / 2;
  // Every node in one point is the worst picture there is
  if (squares === 0) return 1;
  return Math.max(0, 1 - sum * sum / (pairs * squares));
}

/**
 * Pairs of links that cross. Links that share a node do not count, they meet
 * there anyway. Only for a flat layout: lines in space do not cross.
 */
export function crossings(graph, positions) {
  const { links } = graph;
  let count = 0;
  for (let i = 0; i < links.length; i++) {
    const [a, b] = links[i];
    for (let j = i + 1; j < links.length; j++) {
      const [c, d] = links[j];
      if (a === c || a === d || b === c || b === d) continue;
      if (cross(positions[a], positions[b], positions[c], positions[d])) count++;
    }
  }
  return count;
}

/**
 * How different the lengths of the links are: their standard deviation
 * divided by their mean. 0 when all links have the same length.
 */
export function lengthSpread(graph, positions) {
  const lengths = graph.links.map(([a, b]) => distance(positions[a], positions[b]));
  const mean = lengths.reduce((sum, length) => sum + length, 0) / lengths.length;
  if (mean === 0) return 0;
  const variance = lengths.reduce((sum, length) => sum + (length - mean) * (length - mean), 0) / lengths.length;
  return Math.sqrt(variance) / mean;
}

/**
 * Are the nodes next to a node in the picture its neighbors in the graph? For
 * a node with k neighbors, the share of them among the k nodes that are the
 * closest to it in the picture, averaged over the nodes. 1 is the best.
 */
export function neighborsKept(graph, positions) {
  const n = graph.nodes;
  const neighbors = adjacency(graph);
  let total = 0;
  for (let i = 0; i < n; i++) {
    const k = neighbors[i].length;
    const others = [];
    for (let j = 0; j < n; j++) if (j !== i) others.push(j);
    const away = others.map(j => distance(positions[i], positions[j]));
    const closest = others.map((_, index) => index).sort((x, y) => away[x] - away[y]).slice(0, k);
    const mine = new Set(neighbors[i]);
    total += closest.filter(index => mine.has(others[index])).length / k;
  }
  return total / n;
}

/** All four numbers of a layout. `crossings` is null for a layout in space. */
export function measureLayout(graph, reported) {
  const positions = unitSize(reported);
  const flat = positions.every(position => position.length < 3 || position[2] === 0);
  return {
    stress: stress(graph, positions),
    crossings: flat ? crossings(graph, positions) : null,
    lengthSpread: lengthSpread(graph, positions),
    neighborsKept: neighborsKept(graph, positions)
  };
}

/**
 * The place of a number among the numbers of the others, 1 for the best one.
 * Equal numbers share their places: two best ones are both at 1.5. Missing
 * numbers (null) take no place.
 */
export function placeOf(value, others, lessIsBetter = true) {
  let better = 0;
  let same = 0;
  for (const other of others) {
    if (other == null) continue;
    if (other === value) same++;
    else if (other < value === lessIsBetter) better++;
  }
  return better + 1 + same / 2;
}

/**
 * The graph that the numbers are about: nodes are numbered in the order of
 * `ids`, a link between two nodes is kept once, and loops are dropped.
 * `links` are pairs of ids.
 */
export function simpleGraph(ids, links) {
  const indexOf = new Map(ids.map((id, index) => [String(id), index]));
  const seen = new Set();
  const simple = [];
  for (const [from, to] of links) {
    const a = indexOf.get(String(from));
    const b = indexOf.get(String(to));
    if (a === undefined || b === undefined) throw new Error(`A link of an unknown node: ${from} - ${to}`);
    if (a === b) continue;
    const key = a < b ? a * ids.length + b : b * ids.length + a;
    if (seen.has(key)) continue;
    seen.add(key);
    simple.push(a < b ? [a, b] : [b, a]);
  }
  return { nodes: ids.length, links: simple };
}

/** True when there is a path between every two nodes */
export function isConnected(graph) {
  return !shortestPaths(graph).subarray(0, graph.nodes).includes(UNREACHABLE);
}

const UNREACHABLE = 0xffff;

// Number of links between every two nodes, row by row: a search from every node
function shortestPaths(graph) {
  const n = graph.nodes;
  const neighbors = adjacency(graph);
  const hops = new Uint16Array(n * n).fill(UNREACHABLE);
  const queue = new Int32Array(n);
  for (let start = 0; start < n; start++) {
    const row = start * n;
    hops[row + start] = 0;
    queue[0] = start;
    for (let head = 0, tail = 1; head < tail; head++) {
      const node = queue[head];
      for (const next of neighbors[node]) {
        if (hops[row + next] !== UNREACHABLE) continue;
        hops[row + next] = hops[row + node] + 1;
        queue[tail++] = next;
      }
    }
  }
  return hops;
}

function adjacency(graph) {
  const neighbors = Array.from({ length: graph.nodes }, () => []);
  for (const [a, b] of graph.links) {
    neighbors[a].push(b);
    neighbors[b].push(a);
  }
  return neighbors;
}

// The same layout in a box of 1. None of the numbers depend on the size of a
// layout, but a layout that went wrong can have coordinates so large that
// their squares are not numbers anymore.
function unitSize(positions) {
  let size = 0;
  const corner = positions[0].map((_, axis) => {
    const values = positions.map(position => position[axis]);
    size = Math.max(size, Math.max(...values) - Math.min(...values));
    return Math.min(...values);
  });
  if (!(size > 0) || !Number.isFinite(size)) return positions;
  return positions.map(position => position.map((value, axis) => (value - corner[axis]) / size));
}

function distance(p, q) {
  const dz = (p[2] || 0) - (q[2] || 0);
  return Math.hypot(p[0] - q[0], p[1] - q[1], dz);
}

// Do the segments ab and cd cross in a point that is inside of both?
function cross(a, b, c, d) {
  const side = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}
