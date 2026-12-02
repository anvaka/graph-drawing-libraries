/**
 * What we measured about the layouts of the libraries (data/quality.json,
 * produced by `npm run quality`), and how its numbers are shown.
 */
import quality from '../data/quality.json';
import { placeOf } from './layoutQuality.js';

export { quality };

const percent = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 0 });
const whole = new Intl.NumberFormat('en', { maximumFractionDigits: 0 });
const tenths = new Intl.NumberFormat('en', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/**
 * The numbers of a layout: `value` takes them from a record of quality.json,
 * `brief` says in a sentence what the number is, `about` says all of it
 */
export const measures = [
  {
    key: 'stress',
    title: 'Distance error',
    better: 'less',
    brief: 'Distance error is how far the distances between nodes in a picture are from their distances in the graph.',
    // The stress is a mean of squares
    value: numbers => Math.sqrt(numbers.stress),
    format: value => percent.format(value),
    about: 'Two nodes that are three links apart in the graph should be three times as far from each other in the picture as two nodes that share a link. This is how far off the distances of the picture are, as a share of what they should be, at the zoom that suits the picture best: the square root of its stress. A 10 × 10 grid drawn as a perfect grid still has 13%, because the way along the links is longer than the straight line.'
  },
  {
    key: 'crossings',
    title: 'Crossings',
    better: 'less',
    brief: 'Crossings are pairs of links that cross.',
    // What a layout without the number shows in its place
    missing: 'in space',
    value: numbers => numbers.crossings,
    format: value => whole.format(value),
    about: 'Pairs of links that cross. A layout in space has none to count.'
  },
  {
    key: 'lengthSpread',
    title: 'Link length spread',
    better: 'less',
    brief: 'Link length spread is how different the lengths of the links of a picture are.',
    value: numbers => numbers.lengthSpread,
    format: value => percent.format(value),
    about: 'How different the lengths of the links are: their standard deviation as a share of their mean. Links of one length give 0%.'
  },
  {
    key: 'neighborsKept',
    title: 'Neighbors kept',
    better: 'more',
    brief: 'Neighbors kept is how many of the nodes that are the closest to a node in a picture are its neighbors in the graph.',
    value: numbers => numbers.neighborsKept,
    format: value => percent.format(value),
    about: 'For a node with k neighbors, how many of the k nodes that are the closest to it in the picture are its neighbors in the graph. It is 100% when every node has its neighbors, and nobody else, next to it.'
  }
];

// The place of every layout among the layouts of the libraries of the list,
// by every number above, averaged over the numbers that the layout has
const ranks = new Map();
for (const graph of quality.graphs) {
  const ofLibraries = Object.values(quality.libraries).map(numbers => numbers[graph.id]).filter(record => record && !record.failed);
  const everybody = [...Object.values(quality.libraries), ...Object.values(quality.offline || {})];
  for (const record of everybody.map(numbers => numbers[graph.id])) {
    if (!record || record.failed) continue;
    const places = measures.filter(measure => measure.value(record) != null).map(measure => placeOf(
      measure.value(record),
      // A tool that is not on the list gets the place it would have among the libraries
      ofLibraries.filter(other => other !== record).map(other => measure.value(other)),
      measure.better === 'less'
    ));
    ranks.set(record, places.reduce((sum, place) => sum + place, 0) / places.length);
  }
}

measures.push({
  key: 'rank',
  title: 'Overall rank',
  better: 'less',
  brief: `Overall rank is the place of a layout among the layouts of the ${Object.keys(quality.libraries).length} libraries, averaged over distance error, crossings, link length spread and neighbors kept. 1 is a layout that is the best by every one of them.`,
  value: numbers => ranks.get(numbers),
  format: value => tenths.format(value),
  about: `For every graph and every number above, the layouts of the libraries of the list are put in order, the best first. This is the average place of a layout over the ${measures.length} numbers: 1 is a layout that is the best by all of them. Equal layouts share a place. A layout in space has no crossings and is ranked by the other numbers, and a tool that is not on the list gets the place it would have among the libraries. Every number counts as much as the others. That is a choice of ours: you may care about one of them more.`
});

// Time is not a part of the rank: a library that stops early with a poor
// layout is fast, and that makes its layout no better
measures.push({
  key: 'ready',
  title: 'Time to layout',
  better: 'less',
  brief: 'Time to layout is how many seconds after it got the graph a library had the layout that it ended with.',
  value: numbers => numbers.ready,
  format: value => `${tenths.format(value)} s`,
  about: `While a library worked, we measured the distance error of its layout four times a second. This is the moment after which it stayed within one point of the final one, in seconds after the library got the graph. Many libraries keep moving the nodes for seconds after that without making the layout better, and some were still getting better when the ${quality.watchSeconds} seconds were over: their layouts say so. The time is from one computer at its full speed. Most libraries move the nodes a step per frame of the screen, so on graphs this small it shows the pace that a demo chose more than how fast a library computes: "Largest graph" in the list of libraries is about that. It is not a part of the overall rank, a quick layout is not a better one.`
});

/**
 * The distance error of a library, averaged over the graphs. Undefined when
 * it has no layout of one of them.
 */
export function distanceError(example) {
  const numbers = quality.libraries[example] || {};
  const errors = quality.graphs.map(graph => (numbers[graph.id]?.stress == null ? null : Math.sqrt(numbers[graph.id].stress)));
  if (!errors.length || errors.includes(null)) return undefined;
  return errors.reduce((sum, error) => sum + error, 0) / errors.length;
}
