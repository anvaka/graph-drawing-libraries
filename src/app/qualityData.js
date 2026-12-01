/**
 * What we measured about the layouts of the libraries (data/quality.json,
 * produced by `npm run quality`), and how its numbers are shown.
 */
import quality from '../data/quality.json';

export { quality };

const percent = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 0 });
const whole = new Intl.NumberFormat('en', { maximumFractionDigits: 0 });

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
