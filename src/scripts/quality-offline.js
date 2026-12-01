/**
 * Layout quality of tools that are not on the list of the website: they do
 * not run in a browser, or their license does not let us keep a copy here.
 * Such a tool lays out the same graphs on a computer of somebody, and only
 * the positions of the nodes come here. They get the same numbers and the
 * same pictures as the libraries of the list (see scripts/quality.js).
 *
 *   npm run quality:offline              # measure the layouts in data/offline/layouts
 *   npm run quality:offline -- --run     # first run the tools that this computer has
 *
 * data/offline/graphs has the graphs for the tools, as JSON, DOT and GraphML.
 * data/offline/layouts/<tool>/<graph>.json has what a tool made of them:
 * {"runs": [[[id, x, y], ...], ...]}, one or more layouts of the graph. The
 * run with the median stress is the one that is shown.
 * data/offline/tools.json says what the tools are.
 */
import { execFile } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { measureLayout } from '../app/layoutQuality.js';
import { GRAPHS, describe, diagonal, medianRun, picture, readJSON, round } from './qualityGraphs.js';

const run = promisify(execFile);
const RUNS = 3;
// A tool has this long for one layout
const TOOL_MS = 120000;

const offline = new URL('../data/offline/', import.meta.url);
const qualityFile = new URL('../data/quality.json', import.meta.url);
const layoutsFolder = new URL('../public/quality/', import.meta.url);
const tools = JSON.parse(await readFile(new URL('tools.json', offline), 'utf8'));

// How to run the tools that this script can run itself: (graph, seed) => [[id, x, y], ...]
const recipes = {
  'graphviz-neato': (graph, seed) => graphviz('neato', graph, seed),
  'graphviz-fdp': (graph, seed) => graphviz('fdp', graph, seed),
  'graphviz-sfdp': (graph, seed) => graphviz('sfdp', graph, seed),
  'networkx-spring': (graph, seed) => networkx('spring', graph, seed),
  'networkx-kamada-kawai': (graph, seed) => networkx('kamada_kawai', graph, seed)
};

for (const graph of GRAPHS) Object.assign(graph, await describe(graph));
await writeGraphs();
if (process.argv.includes('--run')) await runTools();

const quality = await readJSON(qualityFile, {});
quality.offline = {};
for (const graph of GRAPHS) {
  const file = new URL(`${graph.id}.json`, layoutsFolder);
  const pictures = await readJSON(file, { nodes: graph.nodes, links: graph.links.flat(), layouts: {} });
  pictures.offline = {};
  for (const tool of tools) {
    const made = await readJSON(new URL(`layouts/${tool.id}/${graph.id}.json`, offline), null);
    if (!made) continue;
    const runs = made.runs.map(reported => {
      const positions = inOrder(reported, graph.ids);
      return positions ? { positions, numbers: measureLayout(graph.simple, positions) } : {};
    });
    const median = medianRun(runs);
    if (!median) throw new Error(`${tool.id} has no layout of all nodes of "${graph.id}"`);
    quality.offline[tool.id] ||= {};
    quality.offline[tool.id][graph.id] = {
      stress: round(median.numbers.stress),
      crossings: median.numbers.crossings,
      lengthSpread: round(median.numbers.lengthSpread),
      neighborsKept: round(median.numbers.neighborsKept),
      stresses: runs.map(one => (one.positions ? round(one.numbers.stress) : null))
    };
    pictures.offline[tool.id] = picture(median.positions);
    console.log(`${tool.id} ${graph.id}: stress ${median.numbers.stress.toFixed(3)}`);
  }
  await mkdir(layoutsFolder, { recursive: true });
  await writeFile(file, `${JSON.stringify(pictures)}\n`);
}
await writeFile(qualityFile, `${JSON.stringify(quality, null, 2)}\n`);

/** The graphs in the formats that layout tools read. Ids of nodes are strings. */
async function writeGraphs() {
  const folder = new URL('graphs/', offline);
  await mkdir(folder, { recursive: true });
  for (const graph of GRAPHS) {
    const links = graph.links.map(([a, b]) => [graph.ids[a], graph.ids[b]]);
    const name = id => `"${id.replace(/["\\]/g, '\\$&')}"`;
    const xml = text => text.replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]);

    await writeFile(new URL(`${graph.id}.json`, folder), `${JSON.stringify({ nodes: graph.ids, links })}\n`);
    await writeFile(new URL(`${graph.id}.dot`, folder), [
      'graph {',
      ...graph.ids.map(id => `  ${name(id)};`),
      ...links.map(([a, b]) => `  ${name(a)} -- ${name(b)};`),
      '}', ''
    ].join('\n'));
    await writeFile(new URL(`${graph.id}.graphml`, folder), [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<graphml xmlns="http://graphml.graphdrawing.org/xmlns">',
      '  <graph edgedefault="undirected">',
      ...graph.ids.map(id => `    <node id="${xml(id)}"/>`),
      ...links.map(([a, b]) => `    <edge source="${xml(a)}" target="${xml(b)}"/>`),
      '  </graph>',
      '</graphml>', ''
    ].join('\n'));
  }
}

/** Runs the tools that have a recipe below and are installed here */
async function runTools() {
  for (const tool of tools) {
    const recipe = recipes[tool.id];
    if (!recipe) continue;
    for (const graph of GRAPHS) {
      const runs = [];
      for (let seed = 1; seed <= RUNS; seed++) {
        try {
          runs.push(await recipe(graph, seed));
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
          console.log(`${tool.id}: ${error.path} is not installed, its layouts stay as they are`);
          break;
        }
      }
      if (runs.length < RUNS) break;
      await mkdir(new URL(`layouts/${tool.id}/`, offline), { recursive: true });
      await writeFile(new URL(`layouts/${tool.id}/${graph.id}.json`, offline), `${JSON.stringify({ runs })}\n`);
    }
  }
}

function fileOf(graph, extension) {
  return fileURLToPath(new URL(`graphs/${graph.id}.${extension}`, offline));
}

// The plain output of Graphviz has a line for every node: node name x y width height ...
async function graphviz(engine, graph, seed) {
  const { stdout } = await run(engine, ['-Tplain', `-Gstart=${seed}`, fileOf(graph, 'dot')], { timeout: TOOL_MS, maxBuffer: 1 << 26 });
  return stdout.split('\n').filter(line => line.startsWith('node ')).map(line => {
    const [, id, x, y] = /^node ("(?:[^"\\]|\\.)*"|\S+) (\S+) (\S+)/.exec(line);
    return [id.replace(/^"|"$/g, '').replace(/\\(.)/g, '$1'), Number(x), Number(y)];
  });
}

// NetworkX comes with uv, which gets it into a place of its own
async function networkx(layout, graph, seed) {
  const script = fileURLToPath(new URL('offline/networkx_layout.py', import.meta.url));
  const { stdout } = await run('uv', [
    'run', '--quiet', '--no-project', '--with', 'networkx', '--with', 'numpy', '--with', 'scipy',
    'python', script, fileOf(graph, 'json'), layout, String(seed)
  ], { timeout: TOOL_MS, maxBuffer: 1 << 26 });
  return JSON.parse(stdout);
}

// Positions that a tool reported, in the order of the nodes of the graph
function inOrder(reported, ids) {
  const byId = new Map(reported.map(([id, ...position]) => [String(id), position]));
  const positions = [];
  for (const id of ids) {
    const position = byId.get(id);
    if (!position || position.length < 2 || !position.every(Number.isFinite)) return null;
    positions.push(position);
  }
  return diagonal(positions) > 0 ? positions : null;
}
