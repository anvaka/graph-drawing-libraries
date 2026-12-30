/**
 * Watches a demo of a library while it lays a graph out: a real Chrome opens
 * the page, and when the drawing stops changing, or the time is up, the
 * positions of the nodes are what the library made of the graph.
 * scripts/quality.js and scripts/quality-sized.js measure them.
 */
import { measureLayout, stress } from '../app/layoutQuality.js';
import { launchChrome } from './chrome.js';
import { center, diagonal } from './qualityGraphs.js';

// A demo has this long to load the graph and give it to the library
const LOAD_MS = 60000;
// A library has this long after it got the graph. What it has by then is measured.
export const WATCH_MS = 30000;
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

/**
 * One run of a library on a graph: `address` is the page of its demo with
 * the graph in the query, `graph` is what describe() of qualityGraphs.js
 * gives. Resolves with `{positions, numbers, seconds, settled, ready,
 * improving}`, or with `{failed}` when the library made no layout. Throws when
 * Chrome does not start: that says nothing about the library.
 */
export async function layoutOf(address, graph) {
  // A Chrome that does not start or loses its page is tried again
  for (let attempt = 1; ; attempt++) {
    const result = await oneLayoutOf(address, graph);
    if (result.noBrowser && attempt === ATTEMPTS) throw new Error(`Chrome does not start: ${result.failed}`);
    if (!result.broken || attempt === ATTEMPTS) return result;
  }
}

async function oneLayoutOf(address, graph) {
  let browser;
  try {
    browser = await launchChrome();
    const page = await browser.newPage();
    await page.setViewport({ width: 800, height: 600 });
    await page.goto(address, { timeout: LOAD_MS });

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
      // Compare with what it was a second ago, or longer when the page is slow to answer
      const now = samples.at(-1).at;
      const before = samples.findLast(sample => now - sample.at >= 1000 - POLL_MS / 2);
      if (!before) continue;
      while (samples[0] !== before) samples.shift();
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
    return { failed: error.message.split('\n')[0].slice(0, 120), broken: true, noBrowser: !browser };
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
