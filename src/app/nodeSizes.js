/**
 * Sizes of nodes for the layouts that are measured with nodes that have a
 * size (see sizedQuality.js). A size is `[width, height]` of a box around the
 * position of the node, in the units of the layout. A library that takes
 * sizes gets them from its demo, see runSuite.js.
 *
 * There are three models:
 *
 *   names  - the box that the id of the node needs, as a label would: a
 *            line of text of 20 with 6.5 for every character and 12 around;
 *   degree - a square that grows with the number of neighbors of the node:
 *            its area is 144 for every neighbor;
 *   equal  - a square of 20 for every node. This is for libraries that make a
 *            node as wide as its name on their own: it hides the names from them.
 */
export const MODELS = {
  names: id => [6.5 * String(id).length + 12, 20],
  degree: (id, degree) => {
    const side = 12 * Math.sqrt(Math.max(1, degree));
    return [side, side];
  },
  equal: () => [20, 20]
};

/** The model that a graph of the quality page is measured with: names where the nodes have them */
export function modelOf(graphId) {
  return graphId === 'underground' ? 'names' : 'degree';
}

/**
 * Sizes of the nodes of a graph as the measures have it: `ids` in the order
 * of the nodes and `{ nodes: n, links: [[a, b], ...] }` without loops and
 * repeated links (see simpleGraph in layoutQuality.js).
 */
export function sizesOf(model, ids, graph) {
  const size = sizeModel(model);
  const degree = new Array(graph.nodes).fill(0);
  for (const [a, b] of graph.links) {
    degree[a]++;
    degree[b]++;
  }
  return ids.map((id, index) => size(id, degree[index]));
}

/**
 * The same sizes for an ngraph.graph, as a function of the id of a node. The
 * degree is the number of other nodes that a node is linked with, so that
 * loops and repeated links do not make it larger.
 */
export function sizeOfNodes(model, graph) {
  const size = sizeModel(model);
  const sizes = new Map();
  graph.forEachNode(node => {
    const neighbors = new Set();
    graph.forEachLinkedNode(node.id, other => {
      if (other.id !== node.id) neighbors.add(other.id);
    });
    sizes.set(node.id, size(node.id, neighbors.size));
  });
  return id => sizes.get(id);
}

function sizeModel(model) {
  if (!Object.hasOwn(MODELS, model)) throw new Error(`Unknown sizes "${model}", there are: ${Object.keys(MODELS).join(', ')}`);
  return MODELS[model];
}
