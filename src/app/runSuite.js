/**
 * Loads the graph described by the query string (?graph=grid&n=10&m=10 or
 * ?graph=Miserables) and passes it to the callback. Built as a standalone
 * script that every examples/<library>/02.perf page loads, see
 * vite.runsuite.config.js
 *
 * The callback is always called asynchronously: most graphs are downloaded.
 * Inside of the performance page it can also wait for the visitor to agree,
 * when the library is likely to freeze the tab on the graph, see guard.js
 *
 * With `sizes=names`, `sizes=degree` or `sizes=equal` in the query the nodes have a size
 * (see nodeSizes.js). The callback then gets a second argument, a function
 * that gives `[width, height]` of a node by its id, and a demo of a library
 * that takes sizes passes them on. Without `sizes` there is no second
 * argument, and a demo draws the graph as it always did.
 */
import loadGraph from './loadGraph.js';
import { sizeOfNodes } from './nodeSizes.js';
import { resolveGraphName } from './graphs.js';
import { markRunning, whyAsk } from './guard.js';
import limits from '../data/limits.json';

export default function runSuite(graphReadyCallback) {
  const query = new URLSearchParams(window.location.search);
  const name = resolveGraphName(query.get('graph'));

  loadGraph(name, query).then(async ({ graph, about, credit }) => {
    let sizeOf;
    try {
      if (query.has('sizes')) sizeOf = sizeOfNodes(query.get('sizes'), graph);
    } catch (error) {
      return fail(error.message);
    }
    const nodes = graph.getNodesCount();
    const links = graph.getLinksCount();
    // Guardrails need the toolbar to ask the visitor: a demo page opened on
    // its own starts right away
    const example = insideRunner() ? libraryOfThisPage() : null;
    // With sizes a library does other work: a freeze then says nothing about
    // the same library without them
    const library = example && sizeOf ? `${example} with sizes` : example;
    const ask = library ? whyAsk(library, nodes, links, limits.libraries[example]?.froze) : null;

    tellRunner({ name, about, credit, nodes, links, ask });
    if (ask) await runnerAgrees();
    // If the library never gives the tab back, this note tells the next visit
    if (library && !document.hidden) markRunning({ library, nodes, links, t: Date.now() });

    // Measurements (scripts/measure.js) count from here: the library gets the graph
    performance.mark('graph-ready', { detail: { nodes, links } });
    // A demo may return a function that tells where the nodes are now, as
    // [[id, x, y], ...] with a z for a layout in space, and nothing while the
    // library has no layout yet. Layout quality measurements
    // (scripts/quality.js) call it.
    const positions = graphReadyCallback(graph, sizeOf);
    if (typeof positions === 'function') window.runSuite.positions = positions;
  }, error => fail(`Could not load the graph "${name}": ${error.message}`));

  // The library gets no graph: the page and the toolbar around it say why
  function fail(message) {
    tellRunner({ name, error: message });

    const note = document.createElement('p');
    note.textContent = message;
    note.style.cssText = 'position: relative; margin: 24px; font: 16px/1.5 system-ui, sans-serif;';
    // The container of a demo may fill the page: a note after it is out of sight
    document.body.prepend(note);
  }
}

function insideRunner() {
  return window.parent !== window;
}

// The page with the toolbar (performance.js) shows what was loaded
function tellRunner(details) {
  if (!insideRunner()) return;
  window.parent.postMessage({ source: 'runSuite', ...details }, window.location.origin);
}

// Resolves when the visitor clicks "Render anyway" in the toolbar page
function runnerAgrees() {
  return new Promise(resolve => {
    window.addEventListener('message', function listen(event) {
      if (event.source !== window.parent || event.origin !== window.location.origin) return;
      if (event.data?.source !== 'runner' || event.data.action !== 'render') return;
      window.removeEventListener('message', listen);
      resolve();
    });
  });
}

// Demo pages live in examples/<library>/02.perf/
function libraryOfThisPage() {
  const folder = /\/examples\/([^/]+)\//.exec(window.location.pathname);
  return folder ? decodeURIComponent(folder[1]) : null;
}
