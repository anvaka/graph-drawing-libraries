import test from 'node:test';
import assert from 'node:assert/strict';
import { crossingAngle, linksHidden, linksThroughNodes, overlapping, roomAt, zoomFor, zoomOfNodes } from '../app/sizedQuality.js';

const close = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 1e-9, `${message || ''} ${actual} is not ${expected}`);

// Three nodes in a row, a step of 10 apart, and a path through them
const row = [[0, 0], [10, 0], [20, 0]];
const path = { nodes: 3, links: [[0, 1], [1, 2]] };
const squares = size => row.map(() => [size, size]);

test('boxes that touch need no zoom, boxes twice as wide as their step need a zoom of 2', () => {
  close(zoomFor(row, squares(10)), 1);
  close(zoomFor(row, squares(20)), 2);
  close(zoomFor(row, squares(5)), 0.5);
});

test('boxes are apart as soon as they are apart along one axis', () => {
  // Wide names stacked in a column: only their height has to fit
  const column = [[0, 0], [0, 10], [0, 20]];
  close(zoomFor(column, column.map(() => [100, 10])), 1);
  // On a diagonal the easier axis decides
  close(zoomFor([[0, 0], [10, 5]], [[40, 10], [40, 10]]), 2);
});

test('every node has its own zoom, and nodes on one spot are never apart', () => {
  // The first two are close, the third is far from both
  const zooms = zoomOfNodes([[0, 0], [5, 0], [100, 0]], [[10, 10], [10, 10], [10, 10]]);
  assert.deepEqual(Array.from(zooms), [2, 2, 10 / 95]);
  assert.equal(zoomFor([[3, 3], [3, 3], [50, 50]], [[1, 1], [1, 1], [1, 1]]), Infinity);
});

test('a zoom for a share of the nodes leaves the worst ones out', () => {
  // Twenty nodes in a row with room, and one more on top of the first
  const positions = Array.from({ length: 20 }, (_, index) => [index * 10, 0]);
  positions.push([1, 0]);
  const sizes = positions.map(() => [10, 10]);
  close(zoomFor(positions, sizes), 10);
  // The two nodes on one spot need 10, their neighbor needs 10 / 9, the other 18 need 1
  close(zoomFor(positions, sizes, 0.95), 10);
  close(zoomFor(positions, sizes, 0.9), 10 / 9);
  close(zoomFor(positions, sizes, 0.85), 1);
  close(overlapping(positions, sizes, 1), 3 / 21);
  assert.equal(overlapping(positions, sizes, 10), 0);
});

test('room is the rectangle around the nodes over the area of the nodes', () => {
  // Three boxes of 10 that touch fill their rectangle
  close(roomAt(row, squares(10), 1), 1);
  // Twice the distances: a rectangle of 50 by 10 for 300 of nodes
  close(roomAt(row, squares(10), 2), 500 / 300);
  // A 2 by 2 grid of boxes of 10 with gaps of 10
  const grid = [[0, 0], [20, 0], [0, 20], [20, 20]];
  close(roomAt(grid, grid.map(() => [10, 10]), 1), 900 / 400);
});

test('a link through a node that is not its end is counted, a link past it is not', () => {
  // 0 and 2 are linked over the head of 1
  const over = { nodes: 3, links: [[0, 2]] };
  assert.equal(linksThroughNodes(over, row, squares(4), 1), 1);
  assert.equal(linksThroughNodes(over, [[0, 0], [10, 3], [20, 0]], squares(4), 1), 0);
  assert.equal(linksThroughNodes(over, [[0, 0], [10, 1], [20, 0]], squares(4), 1), 1);
  // The links of the path only touch their own nodes
  assert.equal(linksThroughNodes(path, row, squares(4), 1), 0);
  // Zoomed in, a node that covered a link may let go of it
  assert.equal(linksThroughNodes(over, [[0, 0], [10, 1], [20, 0]], squares(4), 3), 0);
});

test('hidden links: the share of what shows between the two ends of a link', () => {
  const over = { nodes: 3, links: [[0, 2]] };
  // The link shows from 2 to 18, and the node in the middle covers 8 to 12
  close(linksHidden(over, row, squares(4), 1), 4 / 16);
  close(linksHidden(path, row, squares(4), 1), 0);
  // Two nodes that cover the same piece of a link hide it once
  const twice = [[0, 0], [10, 0], [11, 0], [20, 0]];
  close(linksHidden({ nodes: 4, links: [[0, 3]] }, twice, twice.map(() => [4, 4]), 1), 5 / 16);
});

test('a wide box hides more of a link along it than of a link across it', () => {
  const positions = [[0, 0], [20, 0], [10, 10], [10, -10], [10, 0]];
  const sizes = [[2, 2], [2, 2], [2, 2], [2, 2], [8, 2]];
  close(linksHidden({ nodes: 5, links: [[0, 1]] }, positions, sizes, 1), 8 / 18);
  close(linksHidden({ nodes: 5, links: [[2, 3]] }, positions, sizes, 1), 2 / 18);
});

test('the angle of a crossing: a right one, a sharp one, none', () => {
  const two = { nodes: 4, links: [[0, 1], [2, 3]] };
  close(crossingAngle(two, [[0, 0], [10, 10], [0, 10], [10, 0]]), 90);
  close(crossingAngle(two, [[0, 0], [10, 0], [0, -1], [10, 1]]), Math.atan2(2, 10) * 180 / Math.PI);
  assert.equal(crossingAngle(two, [[0, 0], [10, 0], [0, 5], [10, 5]]), null);
});
