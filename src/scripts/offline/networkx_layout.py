"""
A layout of NetworkX for scripts/quality-offline.js.

    python networkx_layout.py graph.json spring|kamada_kawai seed

graph.json is {"nodes": [id, ...], "links": [[id, id], ...]}. Prints
[[id, x, y], ...]. The layouts run with the settings that NetworkX has by
default. Kamada-Kawai starts from the spring layout of the seed: on its own
it starts from a circle, and every run would be the same.
"""
import json
import sys

import networkx as nx

path, layout, seed = sys.argv[1], sys.argv[2], int(sys.argv[3])
with open(path) as file:
    data = json.load(file)

graph = nx.Graph()
graph.add_nodes_from(data["nodes"])
graph.add_edges_from(data["links"])

if layout == "spring":
    positions = nx.spring_layout(graph, seed=seed)
elif layout == "kamada_kawai":
    positions = nx.kamada_kawai_layout(graph, pos=nx.spring_layout(graph, seed=seed))
else:
    sys.exit(f"Unknown layout: {layout}")

print(json.dumps([[node, round(float(x), 5), round(float(y), 5)] for node, (x, y) in positions.items()]))
