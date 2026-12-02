/**
 * Measures how good the layouts of the libraries are: every library draws the
 * same few graphs, and when its drawing stops changing, the positions of the
 * nodes are read from the demo and turned into numbers (see app/layoutQuality.js).
 *
 *   npm run quality                        # all libraries
 *   npm run quality -- kieler_elkjs        # only these example folders
 *
 * Most layouts start from random positions, so a library draws every graph
 * RUNS times, and the run with the median stress is the one that is kept.
 *
 * While a library works, its layout is measured a few times a second: this
 * says how soon it had the layout that it ended with, and whether it was
 * still getting better when the time was up.
 *
 * The numbers go to data/quality.json. The positions of the kept runs go to
 * public/quality/<graph>.json: the website draws the layouts from them, all
 * in the same way, next to the numbers.
 *
 * It needs Chrome. Set CHROME_PATH if it is not in a usual place.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { measureLayout, stress } from '../app/layoutQuality.js';
import { launchChrome, serveWebsite } from './chrome.js';
import { GRAPHS, center, describe, diagonal, medianRun, picture, readJSON, round } from './qualityGraphs.js';

const RUNS = 3;
// A demo has this long to load the graph and give it to the library
const LOAD_MS = 60000;
// A library has this long after it got the graph. What it has by then is measured.
const WATCH_MS = 30000;
// A drawing has stopped when no node moved more than this share of the
// diagonal of the drawing in a second...
const STILL = 0.002;
// ...for this many seconds in a row
const STILL_SECONDS = 3;
const POLL_MS = 250;
// A library has its layout when the distance error (the square root of the
// stress) is this close to the one it ends with, and stays there
const CLOSE = 0.01;
// It is still getting better at the end when the last seconds gained more than that
const LAST_SECONDS = 5;
// A page that is busy does not answer. This is how long one question waits.
const ANSWER_MS = 5000;
const ATTEMPTS = 3;
// Layouts are not slowed down here, each of them needs a processor core
const BROWSERS = Math.max(2, Math.floor(availableParallelism() / 2));

const qualityFile = new URL('../data/quality.json', import.meta.url);
const layoutsFolder = new URL('../public/quality/', import.meta.url);
const libraries = JSON.parse(await readFile(new URL('../data/libraries.json', import.meta.url), 'utf8'));

const requested = process.argv.slice(2);
const unknown = requested.filter(example => !libraries.some(library => library.example === example));
if (unknown.length) {
  console.error(`No such example: ${unknown.join(', ')}`);
  process.exit(1);
}
const measured = libraries.map(library => library.example).filter(example => !requested.length || requested.includes(example));

const started = Date.now();
for (const graph of GRAPHS) Object.assign(graph, await describe(graph));

const server = await serveWebsite();
const jobs = [];
for (const graph of GRAPHS) {
  for (const example of measured) {
    for (let run = 0; run < RUNS; run++) jobs.push({ graph, example });
  }
}
const results = new Map();
const total = jobs.length;
let done = 0;
await Promise.all(Array.from({ length: BROWSERS }, async () => {
  for (let job = jobs.shift(); job; job = jobs.shift()) {
    const result = await layoutOf(job.example, job.graph);
    const key = `${job.example} ${job.graph.id}`;
    results.set(key, [...(results.get(key) || []), result]);
    done++;
    const outcome = result.positions ? `stress ${result.numbers.stress.toFixed(3)} after ${result.seconds} s` : result.failed;
    console.log(`${done}/${total} ${job.example} ${job.graph.id}: ${outcome}`);
  }
}));
await server.close();

// Libraries that were not measured this time stay as they were
const previous = await readJSON(qualityFile, { libraries: {} });
const quality = {
  generated: new Date().toISOString().slice(0, 10),
  runs: RUNS,
  watchSeconds: WATCH_MS / 1000,
  graphs: GRAPHS.map(({ id, short, title, query, about, nodes, links }) => ({ id, short, title, query, about, nodes, links: links.length })),
  libraries: {},
  // Tools that are not on the list, see scripts/quality-offline.js
  offline: previous.offline || {}
};
await mkdir(layoutsFolder, { recursive: true });
for (const graph of GRAPHS) {
  const file = new URL(`${graph.id}.json`, layoutsFolder);
  const before = await readJSON(file, { layouts: {} });
  const kept = before.layouts;
  const layouts = {};
  for (const { example } of libraries) {
    quality.libraries[example] ||= {};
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
      stress: round(median.numbers.stress),
      crossings: median.numbers.crossings,
      lengthSpread: round(median.numbers.lengthSpread),
      neighborsKept: round(median.numbers.neighborsKept),
      // How long the library worked, and whether the drawing had stopped by then
      seconds: median.seconds,
      settled: median.settled,
      // When it had the layout that it ended with, in seconds after it got the graph
      ready: median.ready,
      // Whether the layout was still getting better when the time was up
      improving: median.improving,
      // The stress of every run: how much the result depends on luck
      stresses: runs.map(run => (run.positions ? round(run.numbers.stress) : null))
    };
    layouts[example] = picture(median.positions);
  }
  await writeFile(file, `${JSON.stringify({ nodes: graph.nodes, links: graph.links.flat(), layouts, offline: before.offline || {} })}\n`);
}
await writeFile(qualityFile, `${JSON.stringify(quality, null, 2)}\n`);
console.log(`Saved ${done} runs in ${Math.round((Date.now() - started) / 1000)} seconds`);
process.exit(0);

/**
 * One run of a library on a graph. Resolves with `{positions, numbers,
 * seconds, settled, ready, improving}`, or with `{failed}` when the
 * library made no layout.
 */
async function layoutOf(example, graph) {
  // A Chrome that does not start or loses its page is tried again
  for (let attempt = 1; ; attempt++) {
    const result = await oneLayoutOf(example, graph);
    if (!result.broken || attempt === ATTEMPTS) return result;
  }
}

async function oneLayoutOf(example, graph) {
  let browser;
  try {
    browser = await launchChrome();
    const page = await browser.newPage();
    await page.setViewport({ width: 800, height: 600 });
    await page.goto(`${server.address}examples/${example}/02.perf/index.html?${graph.query}`, { timeout: LOAD_MS });

    const ready = () => performance.getEntriesByName('graph-ready').length > 0;
    const loadedBy = Date.now() + LOAD_MS;
    while (!(await ask(page, ready))) {
      if (Date.now() > loadedBy) return { failed: 'did not get the graph' };
      await sleep(POLL_MS);
    }

    const from = Date.now();
    let last = null;
    let still = 0;
    const samples = [];
    // [seconds since the library got the graph, distance error] of every look at the layout
    const errors = [];
    while (Date.now() - from < WATCH_MS) {
      await sleep(POLL_MS);
      // The page has the clock: it knows when the library got the graph
      const answer = await ask(page, () => ({
        seconds: (performance.now() - performance.getEntriesByName('graph-ready')[0].startTime) / 1000,
        positions: window.runSuite.positions?.()
      }));
      const positions = inOrder(answer?.positions, graph.ids);
      if (!positions) continue;
      last = positions;
      errors.push([answer.seconds, Math.sqrt(stress(graph.simple, unitSize(positions)))]);
      samples.push({ at: Date.now(), positions });
      // Compare with what it was a second ago
      const before = samples.find(sample => Date.now() - sample.at <= 1000 + POLL_MS / 2);
      while (samples[0] !== before) samples.shift();
      if (samples.at(-1).at - before.at < 1000 - POLL_MS / 2) continue;
      still = moved(before.positions, positions) < STILL ? still + 1 : 0;
      if (still >= STILL_SECONDS * 1000 / POLL_MS) break;
    }
    if (!last) return { failed: 'made no layout' };
    return {
      positions: last,
      numbers: measureLayout(graph.simple, last),
      seconds: Math.round((Date.now() - from) / 1000),
      settled: still >= STILL_SECONDS * 1000 / POLL_MS,
      ...overTime(errors)
    };
  } catch (error) {
    return { failed: error.message.split('\n')[0].slice(0, 120), broken: true };
  } finally {
    // A Chrome with a busy page may not close when it is asked to
    await Promise.race([browser?.close(), sleep(5000)]).catch(() => {});
    browser?.process()?.kill('SIGKILL');
  }
}

/**
 * What the distance error did while the library worked. `errors` has
 * [seconds, error] of every look at the layout, the last one is the layout
 * that is measured.
 */
function overTime(errors) {
  const [end, final] = errors.at(-1);
  // The first look after which the error stays close to the final one
  let ready = end;
  for (let i = errors.length - 1; i >= 0 && Math.abs(errors[i][1] - final) <= CLOSE; i--) ready = errors[i][0];
  const earlier = errors.findLast(([seconds]) => seconds <= end - LAST_SECONDS);
  return {
    ready: Math.round(ready * 10) / 10,
    improving: Boolean(earlier) && earlier[1] - final > CLOSE
  };
}

// The same layout in a box of 1: the coordinates of a layout that went wrong
// are too large to square
function unitSize(positions) {
  const size = diagonal(positions);
  if (!(size > 0) || !Number.isFinite(size)) return positions;
  return positions.map(position => position.map(value => value / size));
}

// The answer of the page, or undefined when it is too busy to answer
function ask(page, question) {
  return Promise.race([page.evaluate(question).catch(() => undefined), sleep(ANSWER_MS)]);
}

/**
 * Positions that a demo reported, in the order of the nodes of the graph. Null
 * when the library has not placed every node yet.
 */
function inOrder(reported, ids) {
  if (!Array.isArray(reported) || reported.length < ids.length) return null;
  const byId = new Map(reported.map(([id, ...position]) => [String(id), position]));
  const positions = [];
  for (const id of ids) {
    const position = byId.get(id);
    if (!position || position.length < 2 || !position.every(Number.isFinite)) return null;
    positions.push(position);
  }
  // Nodes that are all in one point are not a layout yet
  return diagonal(positions) > 0 ? positions : null;
}

// The longest way that a node went, as a share of the diagonal of the
// drawing. A drawing that moves as a whole stands still.
function moved(before, after) {
  const drift = center(after).map((value, axis) => value - center(before)[axis]);
  let longest = 0;
  after.forEach((position, index) => {
    const step = Math.hypot(...position.map((value, axis) => value - before[index][axis] - drift[axis]));
    longest = Math.max(longest, step);
  });
  return longest / diagonal(after);
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}
