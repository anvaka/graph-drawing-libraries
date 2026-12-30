/**
 * What the two scripts that measure layouts share: the graphs, and how a
 * layout becomes numbers and a picture. scripts/quality.js measures the
 * libraries of the list in a browser, scripts/quality-offline.js measures
 * tools that do not run there.
 */
import { readFile } from 'node:fs/promises';
import loadGraph from '../app/loadGraph.js';
import { isConnected, simpleGraph } from '../app/layoutQuality.js';

// Small enough for every library, and different in what they ask from a layout.
// All of them are connected: stress needs a path between every two nodes.
export const GRAPHS = [
  { id: 'grid', short: 'Grid', title: 'Grid 10 × 10', query: 'graph=grid&n=10&m=10', about: 'A mesh. Everybody knows what it should look like.' },
  { id: 'tree', short: 'Tree', title: 'Binary tree', query: 'graph=balancedBinTree&n=6', about: 'A balanced binary tree of 6 levels. It can be drawn without crossings.' },
  { id: 'miserables', short: 'Les Mis', title: 'Les Misérables', query: 'graph=Miserables', about: 'Characters of the novel, linked when they share a chapter: a small dense network with groups.' },
  { id: 'underground', short: 'Tube', title: 'London Underground', query: `graph=${encodeURIComponent('London Underground')}`, about: 'Stations and the tracks between them: long chains and a busy middle.' },
  { id: 'mesh', short: 'Mesh', title: 'Mesh dwt_419', query: `graph=${encodeURIComponent('HB/dwt_419')}`, about: 'A structural engineering matrix from the SuiteSparse collection: a mesh of an irregular shape.' },
  { id: 'communities', short: 'Clusters', title: 'Communities', query: `graph=${encodeURIComponent('Benchmark: communities')}`, about: 'Groups of nodes with many links inside of a group and few between them.' }
];

// Pictures of the website are drawn from whole numbers in a square of this size
const PICTURE = 1000;

/** The graph as the measures need it, and the ids of its nodes in that order */
export async function describe({ id, query }) {
  const params = new URLSearchParams(query);
  const { graph } = await loadGraph(params.get('graph'), params);
  const ids = [];
  const links = [];
  graph.forEachNode(node => { ids.push(String(node.id)); });
  graph.forEachLink(link => { links.push([link.fromId, link.toId]); });
  const simple = simpleGraph(ids, links);
  if (!isConnected(simple)) throw new Error(`The graph "${id}" is not connected`);
  return { ids, nodes: simple.nodes, links: simple.links, simple };
}

/**
 * Of the runs of one layout on one graph, the one with the median stress.
 * Runs without positions failed; undefined when all of them did.
 */
export function medianRun(runs) {
  const good = runs.filter(run => run.positions).sort((a, b) => a.numbers.stress - b.numbers.stress);
  return good[Math.floor((good.length - 1) / 2)];
}

/**
 * [x, y, x, y, ...] in whole numbers that fit a square of PICTURE, with the
 * proportions of the layout. A layout in space is turned to the side that
 * shows the most of it.
 */
export function picture(positions) {
  const flat = positions[0].length > 2 ? widestView(positions) : positions;
  const xs = flat.map(position => position[0]);
  const ys = flat.map(position => position[1]);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  const width = Math.max(...xs) - left;
  const height = Math.max(...ys) - top;
  const scale = PICTURE / Math.max(width, height);
  return flat.flatMap(([x, y]) => [
    Math.round((x - left) * scale + (PICTURE - width * scale) / 2),
    Math.round((y - top) * scale + (PICTURE - height * scale) / 2)
  ]);
}

// The two directions in which the positions vary the most (principal components)
function widestView(positions) {
  const middle = center(positions);
  const points = positions.map(position => position.map((value, axis) => value - middle[axis]));
  const first = mainDirection(points);
  const rest = points.map(point => {
    const along = dot(point, first);
    return point.map((value, axis) => value - along * first[axis]);
  });
  const second = mainDirection(rest);
  return points.map(point => [dot(point, first), dot(point, second)]);
}

function mainDirection(points) {
  let direction = [1, 0.5, 0.25];
  for (let step = 0; step < 100; step++) {
    const next = [0, 0, 0];
    for (const point of points) {
      const along = dot(point, direction);
      point.forEach((value, axis) => { next[axis] += along * value; });
    }
    const length = Math.hypot(...next) || 1;
    direction = next.map(value => value / length);
  }
  return direction;
}

function dot(a, b) {
  return a.reduce((sum, value, axis) => sum + value * b[axis], 0);
}

export function center(positions) {
  return positions[0].map((_, axis) => positions.reduce((sum, position) => sum + position[axis], 0) / positions.length);
}

export function diagonal(positions) {
  return Math.hypot(...positions[0].map((_, axis) => {
    const values = positions.map(position => position[axis]);
    return Math.max(...values) - Math.min(...values);
  }));
}

export function round(value) {
  return Math.round(value * 10000) / 10000;
}

/** What is in the file, or `otherwise` when there is no such file. Throws when it is not JSON */
export async function readJSON(file, otherwise) {
  let text;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return otherwise;
    throw error;
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${file.pathname} is not JSON: ${error.message}`);
  }
}
