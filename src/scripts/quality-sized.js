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
 * A library draws every graph RUNS times, and the run with the median stress
 * is the one that is kept, as in scripts/quality.js. Sizes are in the units
 * of the layout, so a layout is measured at the scale that the library gave
 * it. How long a library works is not measured here.
 *
 * The numbers go to data/quality-sized.json, next to the same libraries
 * without sizes: those numbers come from the layouts of scripts/quality.js.
 * The positions of the kept runs go to public/quality/sized/<graph>.json.
 *
 * It needs Chrome. Set CHROME_PATH if it is not in a usual place.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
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
  'kwitosse_graphspotlight': 'box',
  'mbostock_d3': 'circle',
  'mdaines_viz-js': 'box',
  'microsoft_msagljs': 'box',
  'tgdwyer_WebCola': 'box',
  'visjs_vis-network': 'circle'
};

const RUNS = 3;
const BROWSERS = Math.min(4, Math.max(2, Math.floor(availableParallelism() / 2)));
// Boxes that touch do not overlap, whatever the last digit of a position says
const OWN_SCALE = 1 + 1e-6;
// Most of the nodes: the zoom at which all nodes are free depends on the closest two
const MOST = 0.95;

const sizedFile = new URL('../data/quality-sized.json', import.meta.url);
const layoutsFolder = new URL('../public/quality/sized/', import.meta.url);
const plainFile = new URL('../data/quality.json', import.meta.url);
const plainFolder = new URL('../public/quality/', import.meta.url);

const tableOnly = process.argv.includes('--table');
const requested = process.argv.slice(2).filter(argument => argument !== '--table');
const unknown = requested.filter(example => !Object.hasOwn(SIZED, example));
if (unknown.length) {
  console.error(`No demo passes sizes to: ${unknown.join(', ')}`);
  process.exit(1);
}
const measured = tableOnly ? [] : Object.keys(SIZED).filter(example => !requested.length || requested.includes(example));

const started = Date.now();
for (const graph of GRAPHS) {
  Object.assign(graph, await describe(graph));
  graph.model = modelOf(graph.id);
  graph.sizes = sizesOf(graph.model, graph.ids, graph.simple);
}

const results = new Map();
let done = 0;
if (measured.length) {
  const server = await serveWebsite();
  const jobs = [];
  for (const graph of GRAPHS) {
    for (const example of measured) {
      for (let run = 0; run < RUNS; run++) jobs.push({ graph, example });
    }
  }
  const total = jobs.length;
  await Promise.all(Array.from({ length: BROWSERS }, async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const address = `${server.address}examples/${job.example}/02.perf/index.html?${job.graph.query}&sizes=${job.graph.model}`;
      const result = await layoutOf(address, job.graph);
      const key = `${job.example} ${job.graph.id}`;
      results.set(key, [...(results.get(key) || []), result]);
      done++;
      const outcome = result.positions ? `${percent(overlapping(result.positions, job.graph.sizes, OWN_SCALE))} of the nodes overlap` : result.failed;
      console.log(`${done}/${total} ${job.example} ${job.graph.id}: ${outcome}`);
    }
  }));
  await server.close();
}

// Libraries that were not measured this time stay as they were
const previous = await readJSON(sizedFile, { libraries: {} });
const plain = await readJSON(plainFile, { libraries: {} });
const quality = {
  generated: measured.length ? new Date().toISOString().slice(0, 10) : previous.generated,
  runs: RUNS,
  watchSeconds: WATCH_MS / 1000,
  graphs: GRAPHS.map(({ id, short, title, model, nodes, links }) => ({ id, short, title, sizes: model, nodes, links: links.length })),
  // What a node is for the layout of a library: a box or a circle
  shapes: SIZED,
  libraries: {},
  // The same libraries when they know nothing about sizes: their layouts of
  // scripts/quality.js, zoomed until the nodes have room
  withoutSizes: {}
};
await mkdir(layoutsFolder, { recursive: true });
for (const graph of GRAPHS) {
  const file = new URL(`${graph.id}.json`, layoutsFolder);
  const kept = (await readJSON(file, { layouts: {} })).layouts;
  const stored = (await readJSON(new URL(`${graph.id}.json`, plainFolder), { layouts: {} })).layouts;
  const layouts = {};
  for (const example of Object.keys(SIZED)) {
    quality.libraries[example] ||= {};
    quality.withoutSizes[example] ||= {};
    if (stored[example]) {
      quality.withoutSizes[example][graph.id] = withoutSizes(graph, unflatten(stored[example]), plain.libraries[example]?.[graph.id]);
    }
    if (!measured.includes(example)) {
      if (previous.libraries[example]?.[graph.id]) quality.libraries[example][graph.id] = previous.libraries[example][graph.id];
      if (kept[example]) layouts[example] = kept[example];
      continue;
    }
    const runs = results.get(`${example} ${graph.id}`);
    const median = medianRun(runs);
    if (!median) {
      quality.libraries[example][graph.id] = { failed: runs[0].failed };
      continue;
    }
    quality.libraries[example][graph.id] = {
      ...withSizes(graph, median.positions),
      stress: round(median.numbers.stress),
      crossings: median.numbers.crossings,
      // Whether the drawing had stopped when it was measured
      settled: median.settled,
      // The stress of every run: how much the result depends on luck
      stresses: runs.map(run => (run.positions ? round(run.numbers.stress) : null))
    };
    layouts[example] = ownScale(median.positions);
  }
  if (!tableOnly) {
    const sizes = graph.sizes.flat().map(value => Math.round(value * 100) / 100);
    await writeFile(file, `${JSON.stringify({ nodes: graph.nodes, links: graph.links.flat(), sizes, layouts })}\n`);
  }
}
if (!tableOnly) await writeFile(sizedFile, `${JSON.stringify(quality, null, 2)}\n`);

showTable(quality);
if (measured.length) console.log(`\nSaved ${done} runs in ${Math.round((Date.now() - started) / 1000)} seconds`);
process.exit(0);

/**
 * Numbers of a layout that was made with the sizes, at the scale that the
 * library gave it. A number that no zoom can make finite is null.
 */
function withSizes(graph, positions) {
  const { sizes, simple } = graph;
  const zoom = zoomFor(positions, sizes);
  // The picture as it is while its nodes have room, and zoomed in until they have
  const free = Math.max(1, zoom);
  const most = Math.max(1, zoomFor(positions, sizes, MOST));
  return {
    // The share of the nodes that overlap another node
    overlapping: round(overlapping(positions, sizes, OWN_SCALE)),
    // The zoom at which no two nodes overlap: above 1 the layout is too tight for its nodes
    zoom: finite(zoom),
    // The area of the picture over the area of its nodes: as the library made it...
    room: round(roomAt(positions, sizes, 1)),
    // ...zoomed in until no two nodes overlap...
    roomFree: finite(roomAt(positions, sizes, free)),
    // ...and until most of the nodes are free
    roomMost: finite(roomAt(positions, sizes, most)),
    // The share of the length of the links that is behind other nodes, when no two nodes overlap
    hidden: Number.isFinite(free) ? round(linksHidden(simple, positions, sizes, free)) : null
  };
}

/**
 * Numbers of a layout that was made without sizes. Its scale says nothing,
 * so it is zoomed until its nodes have room. `numbers` are the stress and the
 * crossings that scripts/quality.js measured before the positions were rounded.
 */
function withoutSizes(graph, positions, numbers) {
  const { sizes, simple } = graph;
  const zoom = zoomFor(positions, sizes);
  const most = zoomFor(positions, sizes, MOST);
  return {
    roomFree: finite(roomAt(positions, sizes, zoom)),
    roomMost: finite(roomAt(positions, sizes, most)),
    hidden: Number.isFinite(zoom) ? round(linksHidden(simple, positions, sizes, zoom)) : null,
    // At the zoom where most of the nodes are free
    hiddenMost: Number.isFinite(most) ? round(linksHidden(simple, positions, sizes, most)) : null,
    stress: numbers?.stress ?? null,
    crossings: numbers?.crossings ?? null
  };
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

function unflatten(flat) {
  const positions = [];
  for (let i = 0; i + 1 < flat.length; i += 2) positions.push([flat[i], flat[i + 1]]);
  return positions;
}

function percent(share) {
  return `${Math.round(share * 100)}%`;
}

// Every graph with its libraries: with sizes on the left, without on the right
function showTable({ graphs, libraries, withoutSizes: without, shapes }) {
  const number = (value, digits = 1) => (value == null ? '∞' : value.toFixed(digits)).padStart(7);
  const share = value => (value == null ? '—' : percent(value)).padStart(7);
  const error = stress => (stress == null ? '—' : percent(Math.sqrt(stress))).padStart(7);
  const count = value => String(value ?? '—').padStart(7);
  for (const graph of graphs) {
    console.log(`\n== ${graph.title}, ${graph.sizes} (${graph.nodes} nodes, ${graph.links} links)`);
    console.log(`${''.padEnd(30)}| with sizes ${''.padEnd(45)}| without sizes`);
    console.log(`${'library'.padEnd(23)} shape | overlap    zoom    room    free    most  hidden   error   cross |    free    most  hidden   error   cross`);
    for (const example of Object.keys(shapes)) {
      const row = libraries[example]?.[graph.id];
      const other = without[example]?.[graph.id];
      const sized = !row ? ' not measured'.padEnd(64)
        : row.failed ? ` ${row.failed}`.padEnd(64)
        : `${share(row.overlapping)} ${number(row.zoom, 2)} ${number(row.room)} ${number(row.roomFree)} ${number(row.roomMost)} ${share(row.hidden)} ${error(row.stress)} ${count(row.crossings)}${row.settled ? ' ' : '*'}`;
      const plainNumbers = other ? `${number(other.roomFree)} ${number(other.roomMost)} ${share(other.hidden)} ${error(other.stress)} ${count(other.crossings)}` : ' no layout';
      console.log(`${example.padEnd(23)} ${shapes[example].padEnd(6)}|${sized}|${plainNumbers}`);
    }
  }
  console.log('\noverlap: nodes that overlap another node at the scale of the library. zoom: what takes all nodes apart.');
  console.log('room: the picture over the area of its nodes, as it is; free: when no two nodes overlap; most: when 95% of the nodes are free.');
  console.log('hidden: the length of links behind other nodes, when no two nodes overlap. error: the square root of the stress.');
  console.log('*: the drawing was still moving when the time was up.');
}
