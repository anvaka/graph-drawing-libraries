/**
 * How good a layout is for nodes that have a size: a name, a box, a disc.
 * The numbers of layoutQuality.js see a node as a point. Here a node is a box
 * around its position, with sides along the axes: `sizes` has
 * `[width, height]` for every node, in the same order as `positions`.
 *
 * A layout that knows nothing about sizes can be measured too. A picture can
 * be zoomed while its nodes keep their size, the way a map keeps the size of
 * its names. A zoom of 2 doubles the distances between the nodes and leaves
 * the nodes as they are. So the numbers here are taken at the smallest zoom
 * at which the nodes have room, and how large the picture is at that zoom is
 * the first of them.
 *
 * Links are straight lines from node to node here. A library that routes its
 * links around the nodes hides less of them than `linksHidden` says.
 *
 * The graph is as in layoutQuality.js: `{ nodes: n, links: [[a, b], ...] }`.
 */

/**
 * For every node, the smallest zoom at which its box touches no other box.
 * Infinity for nodes that are on one spot: no zoom takes them apart.
 */
export function zoomOfNodes(positions, sizes) {
  const n = positions.length;
  const zooms = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      // Two boxes are apart as soon as they are apart along one of the axes
      const along = (sizes[i][0] + sizes[j][0]) / 2 / Math.abs(positions[i][0] - positions[j][0]);
      const across = (sizes[i][1] + sizes[j][1]) / 2 / Math.abs(positions[i][1] - positions[j][1]);
      const zoom = Math.min(along, across);
      if (zoom > zooms[i]) zooms[i] = zoom;
      if (zoom > zooms[j]) zooms[j] = zoom;
    }
  }
  return zooms;
}

/**
 * The smallest zoom at which the share `free` of the nodes overlaps nothing.
 * With 1 no two nodes overlap; with 0.95 one node of twenty still may.
 */
export function zoomFor(positions, sizes, free = 1) {
  const zooms = Array.from(zoomOfNodes(positions, sizes)).sort((a, b) => a - b);
  const index = Math.min(zooms.length - 1, Math.max(0, Math.ceil(free * zooms.length) - 1));
  return zooms[index];
}

/**
 * The room that a picture takes at a zoom: the area of the rectangle around
 * all of its nodes, divided by the area of the nodes themselves. 1 is a
 * picture without a gap between the nodes.
 */
export function roomAt(positions, sizes, zoom) {
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  let nodes = 0;
  positions.forEach(([x, y], index) => {
    const [width, height] = sizes[index];
    left = Math.min(left, x * zoom - width / 2);
    right = Math.max(right, x * zoom + width / 2);
    top = Math.min(top, y * zoom - height / 2);
    bottom = Math.max(bottom, y * zoom + height / 2);
    nodes += width * height;
  });
  return (right - left) * (bottom - top) / nodes;
}

/** The share of the nodes that overlap another node at a zoom */
export function overlapping(positions, sizes, zoom) {
  const zooms = zoomOfNodes(positions, sizes);
  return zooms.filter(needed => needed > zoom).length / zooms.length;
}

/**
 * The share of the links that run through a node that is not one of their
 * two ends, at a zoom. Such a link reads as two links, or hides behind the
 * node.
 */
export function linksThroughNodes(graph, positions, sizes, zoom) {
  let through = 0;
  for (const [a, b] of graph.links) {
    const from = [positions[a][0] * zoom, positions[a][1] * zoom];
    const to = [positions[b][0] * zoom, positions[b][1] * zoom];
    for (let node = 0; node < positions.length; node++) {
      if (node === a || node === b) continue;
      const center = [positions[node][0] * zoom, positions[node][1] * zoom];
      if (passes(from, to, center, sizes[node])) {
        through++;
        break;
      }
    }
  }
  return through / graph.links.length;
}

/**
 * How much of the links hides behind nodes, at a zoom: of the length of all
 * links between the borders of their own two nodes, the share that is inside
 * of other nodes. A link that runs through a node counts once in
 * `linksThroughNodes`, however little of it is covered; this number tells a
 * picture where links show between the nodes from one where they do not.
 */
export function linksHidden(graph, positions, sizes, zoom) {
  let shown = 0;
  let hidden = 0;
  const at = node => [positions[node][0] * zoom, positions[node][1] * zoom];
  for (const [a, b] of graph.links) {
    const from = at(a);
    const to = at(b);
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    // The link shows from where it leaves its first node to where it enters the second
    const first = inside(from, to, from, sizes[a]);
    const second = inside(from, to, to, sizes[b]);
    const start = first ? first[1] : 0;
    const end = second ? second[0] : 1;
    if (!(end > start)) continue;
    const covered = [];
    for (let node = 0; node < positions.length; node++) {
      if (node === a || node === b) continue;
      const part = inside(from, to, at(node), sizes[node]);
      if (part && part[1] > start && part[0] < end) covered.push([Math.max(part[0], start), Math.min(part[1], end)]);
    }
    covered.sort((x, y) => x[0] - y[0]);
    let reached = start;
    for (const [enter, leave] of covered) {
      if (leave <= reached) continue;
      hidden += (leave - Math.max(enter, reached)) * length;
      reached = leave;
    }
    shown += (end - start) * length;
  }
  return shown > 0 ? hidden / shown : 0;
}

/**
 * The mean angle at which links cross, in degrees. Two links that cross at a
 * right angle are easy to tell apart, two that cross at a sharp angle are
 * not. Null when no links cross.
 */
export function crossingAngle(graph, positions) {
  const { links } = graph;
  let sum = 0;
  let count = 0;
  for (let i = 0; i < links.length; i++) {
    const [a, b] = links[i];
    for (let j = i + 1; j < links.length; j++) {
      const [c, d] = links[j];
      if (a === c || a === d || b === c || b === d) continue;
      if (!cross(positions[a], positions[b], positions[c], positions[d])) continue;
      const first = Math.atan2(positions[b][1] - positions[a][1], positions[b][0] - positions[a][0]);
      const second = Math.atan2(positions[d][1] - positions[c][1], positions[d][0] - positions[c][0]);
      let angle = Math.abs(first - second) % Math.PI;
      if (angle > Math.PI / 2) angle = Math.PI - angle;
      sum += angle;
      count++;
    }
  }
  return count ? sum / count * 180 / Math.PI : null;
}

// Does the segment from p to q go through the inside of a box?
function passes(p, q, center, size) {
  return inside(p, q, center, size) !== null;
}

// The part of the segment from p to q that is inside of a box, as two numbers
// from 0 (at p) to 1 (at q), or null when it stays out (Liang and Barsky)
function inside(p, q, center, [width, height]) {
  let enter = 0;
  let leave = 1;
  for (let axis = 0; axis < 2; axis++) {
    const half = (axis ? height : width) / 2;
    const start = p[axis] - center[axis];
    const step = q[axis] - p[axis];
    if (step === 0) {
      if (Math.abs(start) >= half) return null;
      continue;
    }
    let near = (-half - start) / step;
    let far = (half - start) / step;
    if (near > far) [near, far] = [far, near];
    enter = Math.max(enter, near);
    leave = Math.min(leave, far);
    if (enter >= leave) return null;
  }
  return [enter, leave];
}

// Do the segments ab and cd cross in a point that is inside of both?
function cross(a, b, c, d) {
  const side = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}
