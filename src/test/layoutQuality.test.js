import test from 'node:test';
import assert from 'node:assert/strict';
import { crossings, isConnected, lengthSpread, measureLayout, neighborsKept, placeOf, simpleGraph, stress } from '../app/layoutQuality.js';

const close = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 1e-9, `${message || ''} ${actual} is not ${expected}`);

// A path of four nodes, and a square with its nodes in the order of the walk around it
const path = { nodes: 4, links: [[0, 1], [1, 2], [2, 3]] };
const square = { nodes: 4, links: [[0, 1], [1, 2], [2, 3], [0, 3]] };

test('a path on a straight line has no stress, at any zoom and in any place', () => {
  close(stress(path, [[0, 0], [1, 0], [2, 0], [3, 0]]), 0);
  close(stress(path, [[10, 5], [10, 105], [10, 205], [10, 305]]), 0);
  close(stress(path, [[0, 0, 0], [1, 1, 1], [2, 2, 2], [3, 3, 3]]), 0);
});

test('stress grows when the picture bends the distances', () => {
  // The path folded in the middle: its ends are next to each other
  const folded = stress(path, [[0, 0], [1, 0], [1, 1], [0, 1]]);
  assert.ok(folded > 0.01 && folded < 1, `folded path has a stress of ${folded}`);
  // A path on a line with a last link of 5: the pairs 0-1, 1-2 and 0-2 are as
  // far as in the graph, 2-3 is 5 for 1 step, 1-3 is 6 for 2, 0-3 is 7 for 3
  const ratios = [1, 1, 1, 5, 3, 7 / 3];
  const sum = ratios.reduce((a, b) => a + b);
  const squares = ratios.reduce((a, b) => a + b * b, 0);
  close(stress(path, [[0, 0], [1, 0], [2, 0], [7, 0]]), 1 - sum * sum / (6 * squares));
});

test('all nodes in one point is the worst picture', () => {
  assert.equal(stress(path, [[3, 3], [3, 3], [3, 3], [3, 3]]), 1);
});

test('crossings are counted between links without a common node', () => {
  assert.equal(crossings(square, [[0, 0], [1, 0], [1, 1], [0, 1]]), 0);
  // Two corners swapped: the square becomes a bow tie
  assert.equal(crossings(square, [[0, 0], [1, 0], [0, 1], [1, 1]]), 1);
  // A star: all links meet in the middle, and none of them cross
  const star = { nodes: 5, links: [[0, 1], [0, 2], [0, 3], [0, 4]] };
  assert.equal(crossings(star, [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]), 0);
});

test('links of the same length have no spread', () => {
  close(lengthSpread(square, [[0, 0], [1, 0], [1, 1], [0, 1]]), 0);
  // Lengths of 1 and 3: the mean is 2, the deviation is 1
  close(lengthSpread({ nodes: 3, links: [[0, 1], [1, 2]] }, [[0, 0], [1, 0], [4, 0]]), 0.5);
});

test('neighbors of the graph are the neighbors of a good picture', () => {
  close(neighborsKept(path, [[0, 0], [1, 0], [2, 0], [3, 0]]), 1);
  // Ends of the path swapped with the middle: 1 0 3 2 on a line
  const kept = neighborsKept(path, [[1, 0], [0, 0], [3, 0], [2, 0]]);
  assert.ok(kept < 1, `a shuffled path keeps ${kept}`);
});

test('a layout in space has no crossings to count', () => {
  const flat = measureLayout(square, [[0, 0], [1, 0], [1, 1], [0, 1]]);
  assert.equal(flat.crossings, 0);
  close(flat.neighborsKept, 1);
  assert.equal(measureLayout(square, [[0, 0, 0], [1, 0, 1], [1, 1, 0], [0, 1, 1]]).crossings, null);
});

test('a layout with huge coordinates is measured like the same layout at a normal size', () => {
  const small = measureLayout(path, [[0, 0], [1, 0], [1, 1], [0, 1]]);
  const huge = measureLayout(path, [[0, 0], [1e200, 0], [1e200, 1e200], [0, 1e200]]);
  close(huge.stress, small.stress);
  close(huge.lengthSpread, small.lengthSpread);
  assert.equal(huge.crossings, small.crossings);
});

test('a 10 x 10 grid drawn as a grid is close to perfect', () => {
  const ids = [];
  const links = [];
  const positions = [];
  for (let row = 0; row < 10; row++) {
    for (let column = 0; column < 10; column++) {
      ids.push(`${row}:${column}`);
      positions.push([column, row]);
      if (column) links.push([`${row}:${column - 1}`, `${row}:${column}`]);
      if (row) links.push([`${row - 1}:${column}`, `${row}:${column}`]);
    }
  }
  const grid = simpleGraph(ids, links);
  const numbers = measureLayout(grid, positions);
  // Steps along the streets of a grid are longer than the straight line, so a
  // grid has some stress even when it is drawn as a grid
  assert.ok(numbers.stress < 0.03, `stress of a grid: ${numbers.stress}`);
  assert.equal(numbers.crossings, 0);
  close(numbers.lengthSpread, 0);
  close(numbers.neighborsKept, 1);
});

test('placeOf says where a number is among the others, and equal numbers share places', () => {
  assert.equal(placeOf(3, [5, 4, null, 9]), 1);
  assert.equal(placeOf(5, [3, 4, 9]), 3);
  // Two best ones take the places 1 and 2
  assert.equal(placeOf(0, [0, 7]), 1.5);
  assert.equal(placeOf(0, [0, 0, 7]), 2);
  // When more is better
  assert.equal(placeOf(0.9, [0.5, 0.95, 0.2], false), 2);
  assert.equal(placeOf(1, []), 1);
});

test('simpleGraph keeps one link between two nodes and drops loops', () => {
  const graph = simpleGraph(['a', 'b', 'c'], [['a', 'b'], ['b', 'a'], ['a', 'a'], ['b', 'c']]);
  assert.deepEqual(graph, { nodes: 3, links: [[0, 1], [1, 2]] });
  assert.ok(isConnected(graph));
  assert.ok(!isConnected(simpleGraph(['a', 'b', 'c'], [['a', 'b']])));
  assert.throws(() => simpleGraph(['a'], [['a', 'x']]));
});
