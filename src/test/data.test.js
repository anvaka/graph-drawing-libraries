import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import generators from 'ngraph.generators';
import graphTypes, { queryNames } from '../app/graphTypes.js';
import { BENCHMARK, customSizeOf, graphGroups, nodeCountOf, resolveGraphName } from '../app/graphs.js';
import loadGraph, { generated, labelled } from '../app/loadGraph.js';

const readJSON = name => JSON.parse(readFileSync(new URL(`../data/${name}`, import.meta.url), 'utf8'));
const libraries = readJSON('libraries.json');
const stats = readJSON('stats.json');

test('every library has a demo', () => {
  // A library that cannot be run here is not listed: the list is for comparing
  for (const library of libraries) {
    assert.ok(library.example, `${library.repo} has no example folder`);
  }
});

test('every example has basic and performance pages', () => {
  const examples = libraries.filter(library => library.example);
  assert.ok(examples.length > 0);

  for (const { example } of examples) {
    for (const page of ['01.basic', '02.perf']) {
      const file = new URL(`../public/examples/${example}/${page}/index.html`, import.meta.url);
      assert.ok(existsSync(file), `${example}/${page}/index.html is missing`);
    }
  }
});

test('every library has a picture in README.md', () => {
  const readme = readFileSync(new URL('../../README.md', import.meta.url), 'utf8');
  for (const { example } of libraries) {
    const picture = `screenshots/${example}.png`;
    const hint = 'run "npm run screenshots"';
    assert.ok(existsSync(new URL(`../../${picture}`, import.meta.url)), `${picture} is missing, ${hint}`);
    assert.ok(readme.includes(`src="${picture}"`), `README.md does not show ${picture}, ${hint}`);
  }
});

test('every library has a picture in the list of the website', () => {
  for (const { example } of libraries) {
    const picture = `public/thumbnails/${example}.png`;
    assert.ok(existsSync(new URL(`../${picture}`, import.meta.url)), `${picture} is missing, run "npm run screenshots"`);
  }
});

test('every library was measured', () => {
  // The performance test asks before a graph that froze the tab in the measurements
  const limits = readJSON('limits.json').libraries;
  for (const { example } of libraries) {
    assert.ok(limits[example], `${example} is not in limits.json, run "npm run measure -- ${example}"`);
  }
});

test('every library has layouts of the quality graphs', () => {
  const quality = readJSON('quality.json');
  assert.ok(quality.graphs.length > 0);
  for (const graph of quality.graphs) {
    const file = new URL(`../public/quality/${graph.id}.json`, import.meta.url);
    assert.ok(existsSync(file), `public/quality/${graph.id}.json is missing, run "npm run quality"`);
    const pictures = JSON.parse(readFileSync(file, 'utf8'));
    assert.equal(pictures.links.length, graph.links * 2);

    for (const { example } of libraries) {
      const numbers = quality.libraries[example]?.[graph.id];
      assert.ok(numbers, `${example} has no numbers for "${graph.id}", run "npm run quality -- ${example}"`);
      // A library that made no layout says why, and has no picture
      if (numbers.failed) continue;
      assert.ok(numbers.stress >= 0 && numbers.stress <= 1, `${example} has a stress of ${numbers.stress} on "${graph.id}"`);
      assert.equal(pictures.layouts[example]?.length, graph.nodes * 2, `${example} has no picture of "${graph.id}"`);
      // When it had the layout that it ended with
      assert.ok(numbers.ready >= 0 && numbers.ready <= quality.watchSeconds + 1, `${example} has no time of "${graph.id}"`);
    }
  }
});

test('tools that are not on the list have layouts and a description', () => {
  const quality = readJSON('quality.json');
  const tools = readJSON('offline/tools.json');
  const known = new Set(tools.map(tool => tool.id));
  for (const id of Object.keys(quality.offline)) {
    assert.ok(known.has(id), `${id} is not in data/offline/tools.json`);
  }
  for (const tool of tools) {
    for (const field of ['id', 'name', 'url', 'license', 'about']) {
      assert.ok(tool[field], `${tool.id || tool.name} has no ${field} in data/offline/tools.json`);
    }
    assert.ok(quality.offline[tool.id], `${tool.id} is not measured, run "npm run quality:offline"`);
  }
});

test('every library has statistics', () => {
  const known = new Set(stats.libraries.map(record => record.repo));
  for (const { repo } of libraries) {
    assert.ok(known.has(repo), `${repo} is not in stats.json, run "npm run stats"`);
  }
});

test('graph types match ngraph.generators', () => {
  for (const graphType of graphTypes) {
    assert.equal(typeof generators[graphType.name], 'function', `${graphType.name} generator does not exist`);
    assert.ok(graphType.params.length <= queryNames.length);

    const graph = generators[graphType.name](...graphType.params.map(param => param.value));
    assert.ok(graph.getNodesCount() > 0, `${graphType.name} produced an empty graph`);
  }
});

test('every graph of the picker has a source', () => {
  const names = graphGroups.flatMap(group => group.graphs);
  assert.equal(new Set(names).size, names.length, 'a graph is listed twice');

  for (const name of names) {
    const known = customSizeOf(name) || generated[name] || labelled[name] ||
      name.startsWith(BENCHMARK) || name.includes('/');
    assert.ok(known, `loadGraph.js cannot load "${name}"`);
    assert.equal(resolveGraphName(name), name);
  }
});

test('generated graphs have the size that the picker shows', async () => {
  for (const name of Object.keys(generated)) {
    const { graph } = await loadGraph(name);
    assert.ok(graph.getLinksCount() > 0, `${name} has no links`);

    // Either the list of sizes or the name itself ("Grid 100x100 (10k)") says it.
    // "Many pieces (300)" counts pieces, not nodes.
    const thousands = /\((\d+)k\)$/.exec(name);
    const expected = nodeCountOf(name) || (thousands && thousands[1] * 1000);
    if (!expected) continue;

    const actual = graph.getNodesCount();
    assert.ok(Math.abs(actual - expected) <= expected * 0.05, `${name} has ${actual} nodes, expected about ${expected}`);
  }
});

test('graphs of a chosen size use defaults for missing arguments', async () => {
  const { graph } = await loadGraph('grid', new URLSearchParams({ n: '3' }));
  assert.equal(graph.getNodesCount(), 3 * 10);
});
