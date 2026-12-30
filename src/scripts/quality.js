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
 * still getting better when the time was up (see watchLayout.js).
 *
 * The numbers go to data/quality.json. The positions of the kept runs go to
 * public/quality/<graph>.json: the website draws the layouts from them, all
 * in the same way, next to the numbers.
 *
 * It needs Chrome. Set CHROME_PATH if it is not in a usual place.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { serveWebsite } from './chrome.js';
import { GRAPHS, describe, medianRun, picture, readJSON, round } from './qualityGraphs.js';
import { WATCH_MS, layoutOf } from './watchLayout.js';

const RUNS = 3;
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

// Libraries that are not measured this time stay as they were. A file that
// cannot be read stops the script here, before the long part.
const previous = await readJSON(qualityFile, { libraries: {} });
const stored = new Map();
for (const { id } of GRAPHS) stored.set(id, await readJSON(new URL(`${id}.json`, layoutsFolder), { layouts: {} }));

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
    const result = await layoutOf(`${server.address}examples/${job.example}/02.perf/index.html?${job.graph.query}`, job.graph);
    const key = `${job.example} ${job.graph.id}`;
    results.set(key, [...(results.get(key) || []), result]);
    done++;
    const outcome = result.positions ? `stress ${result.numbers.stress.toFixed(3)} after ${result.seconds} s` : result.failed;
    console.log(`${done}/${total} ${job.example} ${job.graph.id}: ${outcome}`);
  }
}));
await server.close();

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
  const before = stored.get(graph.id);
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
