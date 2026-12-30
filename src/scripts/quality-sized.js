/**
 * Measures the layouts of the libraries that take sizes of nodes: a demo is
 * opened with `sizes` in its address (see app/runSuite.js), the library gets
 * a box for every node of the same few graphs as in scripts/quality.js, and
 * what it makes of them is turned into numbers (see app/sizedQuality.js).
 *
 *   npm run quality:sized                    # all libraries that take sizes
 *   npm run quality:sized -- mbostock_d3     # only these example folders
 *   npm run quality:sized -- --table         # only show what was measured before
 *
 * Every library also draws the same graphs without sizes, to compare with.
 * The layouts of scripts/quality.js do not do for that: they are stored in
 * whole numbers, and the room that nodes need depends on the closest two.
 *
 * A library draws every graph RUNS times. Each number is the median of the
 * runs on its own: two runs with the same stress may need very different room.
 * Sizes are in the units of the layout, so a layout is measured at the scale
 * that the library gave it. How long a library works is not measured here.
 *
 * The libraries work with their default distances between linked nodes. Where
 * the default is short for the boxes, they are packed and cover the links.
 *
 * The numbers go to data/quality-sized.json. The positions of the runs with
 * the median stress go to public/quality/sized/<graph>.json.
 *
 * It needs Chrome. Set CHROME_PATH if it is not in a usual place.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { modelOf, sizesOf } from '../app/nodeSizes.js';
import { linksHidden, overlapping, roomAt, zoomFor } from '../app/sizedQuality.js';
import { serveWebsite } from './chrome.js';
import { GRAPHS, describe, medianRun, readJSON, round } from './qualityGraphs.js';
import { WATCH_MS, layoutOf } from './watchLayout.js';

/**
 * The libraries whose demos pass sizes on, and what a node is for the
 * library: a box, or a circle. The demo of a library that knows only circles
 * gives it the smallest circle around the box, unless the library makes the
 * circle itself.
 */
const SIZED = {
  'antvis_G6': 'circle',
  'cpettitt_dagre': 'box',
  'cytoscape_cytoscape.js': 'box',
  'jacomyal_sigma.js': 'circle',
  'kieler_elkjs': 'box',
  'mbostock_d3': 'circle',
  'mdaines_viz-js': 'box',
  'microsoft_msagljs': 'box',
  'tgdwyer_WebCola': 'box',
  'visjs_vis-network': 'circle'
};

// Without sizes these make a node as wide as its name. They would know the
// sizes of the names after all, so they get the same size for every node.
const SIZE_BY_NAME = ['mdaines_viz-js', 'microsoft_msagljs'];

// What to know when reading the numbers of a library
const NOTES = {
  'cytoscape_cytoscape.js': 'its cose layout takes the width of a node for the height and the height for the width, so wide names overlap'
};

const RUNS = 5;
const BROWSERS = Math.min(4, Math.max(2, Math.floor(availableParallelism() / 2)));
// Boxes that touch do not overlap, whatever the last digit of a position says
const OWN_SCALE = 1 + 1e-6;
// Most of the nodes: the zoom at which all nodes are free depends on the closest two
const MOST = 0.95;

const sizedFile = new URL('../data/quality-sized.json', import.meta.url);
const layoutsFolder = new URL('../public/quality/sized/', import.meta.url);

const tableOnly = process.argv.includes('--table');
const requested = process.argv.slice(2).filter(argument => argument !== '--table');
const unknown = requested.filter(example => !Object.hasOwn(SIZED, example));
if (unknown.length) {
  console.error(`No demo passes sizes to: ${unknown.join(', ')}`);
  process.exit(1);
}
const previous = await readJSON(sizedFile, { libraries: {}, withoutSizes: {} });
if (tableOnly) {
  if (!previous.graphs) throw new Error('Nothing was measured yet');
  showTable(previous);
  process.exit(0);
}
const measured = Object.keys(SIZED).filter(example => !requested.length || requested.includes(example));

const started = Date.now();
for (const graph of GRAPHS) {
  Object.assign(graph, await describe(graph));
  graph.model = modelOf(graph.id);
  graph.sizes = sizesOf(graph.model, graph.ids, graph.simple);
  // Layouts of the libraries that are not measured this time stay as they
  // were, which is wrong when the graph is not the same anymore
  const stored = await readJSON(layoutsFile(graph), null);
  graph.kept = stored?.layouts || {};
  const same = !stored || JSON.stringify([stored.nodes, stored.links]) === JSON.stringify([graph.nodes, graph.links.flat()]);
  if (!same && measured.length < Object.keys(SIZED).length) {
    throw new Error(`The graph "${graph.id}" has changed since it was measured: measure all libraries again`);
  }
}

const results = new Map();
const server = await serveWebsite();
const jobs = [];
for (const graph of GRAPHS) {
  for (const example of measured) {
    for (const known of [true, false]) {
      for (let run = 0; run < RUNS; run++) jobs.push({ graph, example, known });
    }
  }
}
const total = jobs.length;
let done = 0;
await Promise.all(Array.from({ length: BROWSERS }, async () => {
  for (let job = jobs.shift(); job; job = jobs.shift()) {
    const { graph, example, known } = job;
    const result = await layoutOf(addressOf(graph, example, known), graph);
    if (result.positions) Object.assign(result.numbers, known ? withSizes(graph, result.positions) : withoutSizes(graph, result.positions));
    const key = keyOf(graph, example, known);
    results.set(key, [...(results.get(key) || []), result]);
    done++;
    const outcome = result.positions ? `room for all nodes ${result.numbers.roomFree.toFixed(1)}` : result.failed;
    console.log(`${done}/${total} ${example} ${graph.id} ${known ? 'with' : 'without'} sizes: ${outcome}`);
  }
}));
await server.close();

// Libraries that were not measured this time stay as they were
const quality = {
  generated: new Date().toISOString().slice(0, 10),
  runs: RUNS,
  watchSeconds: WATCH_MS / 1000,
  graphs: GRAPHS.map(({ id, short, title, model, nodes, links }) => ({ id, short, title, sizes: model, nodes, links: links.length })),
  // What a node is for the layout of a library: a box or a circle
  shapes: SIZED,
  notes: NOTES,
  libraries: {},
  // The same libraries when they know nothing about sizes: their layouts are
  // zoomed until the nodes have room
  withoutSizes: {}
};
await mkdir(layoutsFolder, { recursive: true });
for (const graph of GRAPHS) {
  const layouts = {};
  for (const example of Object.keys(SIZED)) {
    for (const [known, group] of [[true, 'libraries'], [false, 'withoutSizes']]) {
      quality[group][example] ||= {};
      const before = previous[group][example]?.[graph.id];
      if (measured.includes(example)) quality[group][example][graph.id] = summary(results.get(keyOf(graph, example, known)));
      else if (before) quality[group][example][graph.id] = before;
    }
    const median = measured.includes(example) && medianRun(results.get(keyOf(graph, example, true)));
    if (median) layouts[example] = ownScale(median.positions);
    else if (!measured.includes(example) && graph.kept[example]) layouts[example] = graph.kept[example];
  }
  const sizes = graph.sizes.flat().map(value => Math.round(value * 100) / 100);
  await writeFile(layoutsFile(graph), `${JSON.stringify({ nodes: graph.nodes, links: graph.links.flat(), sizes, layouts })}\n`);
}
await writeFile(sizedFile, `${JSON.stringify(quality, null, 2)}\n`);

showTable(quality);
console.log(`\nSaved ${done} runs in ${Math.round((Date.now() - started) / 1000)} seconds`);
process.exit(0);

function layoutsFile(graph) {
  return new URL(`${graph.id}.json`, layoutsFolder);
}

function keyOf(graph, example, known) {
  return `${example} ${graph.id} ${known}`;
}

// The page of a demo that lays the graph out, whether its library knows the sizes or not
function addressOf(graph, example, known) {
  const model = known ? graph.model : SIZE_BY_NAME.includes(example) ? 'equal' : null;
  return `${server.address}examples/${example}/02.perf/index.html?${graph.query}${model ? `&sizes=${model}` : ''}`;
}

/**
 * What is stored about the runs of a library on a graph: the median of every
 * number, and the numbers that say how much the result depends on luck for
 * each of the runs. A number that no zoom can make finite is null.
 */
function summary(runs) {
  const good = runs.filter(run => run.positions);
  if (!good.length) return { failed: runs[0].failed };
  const result = {};
  for (const name of Object.keys(good[0].numbers)) {
    if (name === 'lengthSpread' || name === 'neighborsKept') continue;
    const values = good.map(run => run.numbers[name]).sort((a, b) => a - b);
    result[name] = finite(values[Math.floor((values.length - 1) / 2)]);
  }
  // Whether the drawing had stopped in every run when it was measured
  result.settled = good.every(run => run.settled);
  result.stresses = runs.map(run => (run.positions ? finite(run.numbers.stress) : null));
  result.roomsFree = runs.map(run => (run.positions ? finite(run.numbers.roomFree) : null));
  return result;
}

/**
 * Numbers of a layout that was made with the sizes, at the scale that the
 * library gave it. Infinity is a number that no zoom can make finite.
 */
function withSizes(graph, positions) {
  const { sizes, simple } = graph;
  const zoom = zoomFor(positions, sizes);
  // The picture as it is while its nodes have room, and zoomed in until they have
  const free = Math.max(1, zoom);
  const most = Math.max(1, zoomFor(positions, sizes, MOST));
  return {
    // The share of the nodes that overlap another node
    overlapping: overlapping(positions, sizes, OWN_SCALE),
    // The zoom at which no two nodes overlap: above 1 the layout is too tight for its nodes
    zoom,
    // The area of the picture over the area of its nodes: as the library made it...
    room: roomAt(positions, sizes, 1),
    // ...zoomed in until no two nodes overlap...
    roomFree: roomFor(graph, positions, free),
    // ...and until most of the nodes are free
    roomMost: roomFor(graph, positions, most),
    // The share of the length of the links that is behind other nodes, when no two nodes overlap
    hidden: Number.isFinite(free) ? linksHidden(simple, positions, sizes, free) : Infinity
  };
}

/**
 * Numbers of a layout that was made without sizes. Its scale says nothing,
 * so it is zoomed until its nodes have room.
 */
function withoutSizes(graph, positions) {
  const { sizes, simple } = graph;
  const zoom = zoomFor(positions, sizes);
  const most = zoomFor(positions, sizes, MOST);
  return {
    roomFree: roomFor(graph, positions, zoom),
    roomMost: roomFor(graph, positions, most),
    hidden: Number.isFinite(zoom) ? linksHidden(simple, positions, sizes, zoom) : Infinity,
    // At the zoom where most of the nodes are free
    hiddenMost: Number.isFinite(most) ? linksHidden(simple, positions, sizes, most) : Infinity
  };
}

// No picture is large enough for two nodes that are on one spot
function roomFor({ sizes }, positions, zoom) {
  return Number.isFinite(zoom) ? roomAt(positions, sizes, zoom) : Infinity;
}

function finite(value) {
  return Number.isFinite(value) ? round(value) : null;
}

/**
 * [x, y, x, y, ...] at the scale of the library, with one digit after the
 * point and the corner of the layout at 0. Pictures are drawn from them; the
 * numbers above are measured before the positions are rounded.
 */
function ownScale(positions) {
  const left = Math.min(...positions.map(position => position[0]));
  const top = Math.min(...positions.map(position => position[1]));
  return positions.flatMap(([x, y]) => [Math.round((x - left) * 10) / 10, Math.round((y - top) * 10) / 10]);
}

function percent(share) {
  return `${Math.round(share * 100)}%`;
}

// Every graph with its libraries: with sizes on the left, without on the right
function showTable({ graphs, libraries, withoutSizes: without, shapes, notes = {} }) {
  const number = (value, digits = 1) => (value == null ? '∞' : value.toFixed(digits)).padStart(7);
  const share = value => (value == null ? '—' : percent(value)).padStart(7);
  const error = stress => (stress == null ? '—' : percent(Math.sqrt(stress))).padStart(7);
  const count = value => String(value ?? '—').padStart(7);
  for (const graph of graphs) {
    console.log(`\n== ${graph.title}, ${graph.sizes} (${graph.nodes} nodes, ${graph.links} links)`);
    console.log(`${''.padEnd(30)}| with sizes ${''.padEnd(52)}| without sizes`);
    console.log(`${'library'.padEnd(23)} shape | overlap    zoom    room    free    most  hidden   error   cross |    free    most  hidden   error   cross`);
    for (const example of Object.keys(shapes)) {
      const row = libraries[example]?.[graph.id];
      const other = without[example]?.[graph.id];
      const sized = !row ? ' not measured'.padEnd(64)
        : row.failed ? ` ${row.failed}`.padEnd(64)
        : `${share(row.overlapping)} ${number(row.zoom, 2)} ${number(row.room)} ${number(row.roomFree)} ${number(row.roomMost)} ${share(row.hidden)} ${error(row.stress)} ${count(row.crossings)}${row.settled ? ' ' : '*'}`;
      const plainNumbers = !other ? ' no layout' : other.failed ? ` ${other.failed}` : `${number(other.roomFree)} ${number(other.roomMost)} ${share(other.hidden)} ${error(other.stress)} ${count(other.crossings)}`;
      console.log(`${example.padEnd(23)} ${shapes[example].padEnd(6)}|${sized}|${plainNumbers}`);
    }
  }
  console.log('\noverlap: nodes that overlap another node at the scale of the library. zoom: what takes all nodes apart.');
  console.log('room: the picture over the area of its nodes, as it is; free: when no two nodes overlap; most: when 95% of the nodes are free.');
  console.log('hidden: the length of links behind other nodes, when no two nodes overlap. error: the square root of the stress.');
  console.log('*: the drawing was still moving in one of the runs when the time was up.');
  for (const [example, note] of Object.entries(notes)) console.log(`${example}: ${note}.`);
}
