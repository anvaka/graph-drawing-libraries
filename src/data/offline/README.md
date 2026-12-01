# Layouts of tools that are not on the list

The list of the website has libraries that run in a browser tab and that we can keep a copy
of. Other tools can still be compared: [layout quality](https://anvaka.github.io/graph-drawing-libraries/quality/)
needs only the positions of the nodes.

* `graphs/` has the six graphs of that page as JSON (`{"nodes": [id, ...], "links": [[id, id], ...]}`),
  DOT and GraphML. Ids are strings. The graphs are undirected and connected, without loops and
  repeated links.
* `layouts/<tool>/<graph>.json` has what a tool made of a graph: `{"runs": [[[id, x, y], ...], ...]}`.
  One run is enough. When the tool starts from random positions, three runs are better: the
  run with the median stress is the one that is shown. A layout in space has `[id, x, y, z]`.
* `tools.json` says what the tools are: `id` (the folder in `layouts`), `name`, `url`,
  `license`, and a sentence `about` it.

`npm run quality:offline` in `src` measures the layouts and adds them to the page.
`npm run quality:offline -- --run` first runs the tools that the script knows how to run
(`scripts/quality-offline.js`): Graphviz, when it is installed, and NetworkX through
[uv](https://docs.astral.sh/uv/).

To add a tool, lay out the graphs with its default settings, add the positions and a record
in `tools.json`, and say in the pull request how the layouts were made.
