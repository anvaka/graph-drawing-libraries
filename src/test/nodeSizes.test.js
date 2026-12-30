import test from 'node:test';
import assert from 'node:assert/strict';
import createGraph from 'ngraph.graph';
import { MODELS, modelOf, sizeOfNodes, sizesOf } from '../app/nodeSizes.js';

test('a name gets a box for a line of its text', () => {
  assert.deepEqual(MODELS.names('Bank'), [6.5 * 4 + 12, 20]);
  assert.deepEqual(MODELS.names("King's Cross St. Pancras"), [6.5 * 24 + 12, 20]);
  // An id that is a number is as long as it is written
  assert.deepEqual(MODELS.names(1024), [6.5 * 4 + 12, 20]);
});

test('a node gets a square with an area of 144 for every neighbor', () => {
  assert.deepEqual(MODELS.degree('a', 1), [12, 12]);
  assert.deepEqual(MODELS.degree('a', 4), [24, 24]);
  assert.deepEqual(MODELS.degree('a', 9), [36, 36]);
  // A node without links is as large as a node with one
  assert.deepEqual(MODELS.degree('a', 0), [12, 12]);
});

test('the London Underground is measured with names, the other graphs with degrees', () => {
  assert.equal(modelOf('underground'), 'names');
  for (const id of ['grid', 'tree', 'miserables', 'mesh', 'communities']) assert.equal(modelOf(id), 'degree');
});

test('sizes of a graph of the measures, in the order of its nodes', () => {
  // A star: the node in the middle has three neighbors
  const star = { nodes: 4, links: [[0, 1], [0, 2], [0, 3]] };
  const side = 12 * Math.sqrt(3);
  assert.deepEqual(sizesOf('degree', ['hub', 'a', 'b', 'c'], star), [[side, side], [12, 12], [12, 12], [12, 12]]);
  assert.deepEqual(sizesOf('names', ['hub', 'a', 'b', 'c'], star), [[31.5, 20], [18.5, 20], [18.5, 20], [18.5, 20]]);
});

test('a demo gets the same sizes: loops and repeated links do not count', () => {
  const graph = createGraph({ multigraph: true });
  graph.addLink('hub', 'a');
  graph.addLink('hub', 'b');
  graph.addLink('hub', 'c');
  graph.addLink('a', 'hub');
  graph.addLink('b', 'b');
  const sizeOf = sizeOfNodes('degree', graph);
  const side = 12 * Math.sqrt(3);
  assert.deepEqual(sizeOf('hub'), [side, side]);
  assert.deepEqual(sizeOf('a'), [12, 12]);
  assert.deepEqual(sizeOf('b'), [12, 12]);
  assert.deepEqual(sizeOfNodes('names', graph)('hub'), [31.5, 20]);
});

test('an unknown model is an error that names the models', () => {
  assert.throws(() => sizesOf('circles', [], { nodes: 0, links: [] }), /Unknown sizes "circles", there are: names, degree, equal/);
  assert.throws(() => sizeOfNodes('toString', createGraph()), /Unknown sizes/);
});
