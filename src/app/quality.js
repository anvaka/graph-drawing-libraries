/**
 * The page about the quality of layouts: the same graphs laid out by every
 * library, as pictures with numbers under them. The numbers are made by
 * scripts/quality.js (data/quality.json), the pictures are drawn here from
 * the positions that the script saved (public/quality/<graph>.json).
 */
import libraries, { demoAddress } from './libraries.js';
import { measures, quality } from './qualityData.js';
import tools from '../data/offline/tools.json';

const ALL = 'all';
const query = new URLSearchParams(window.location.search);
const graphSelect = document.querySelector('#graph');
const measureSelect = document.querySelector('#measure');
const results = document.querySelector('#results');
const numberFormat = new Intl.NumberFormat('en');

// What is drawn: the libraries of the list, then the tools that are not on it
const groups = [
  {
    numbers: quality.libraries,
    layouts: 'layouts',
    rows: libraries.map(library => ({
      id: library.example,
      name: library.name,
      // The live demo of the library with a graph of this page
      href: graph => `../${demoAddress(library.example)}&${graph.query}`
    }))
  },
  {
    title: 'Not on the list',
    numbers: quality.offline,
    layouts: 'offline',
    rows: tools.filter(tool => quality.offline[tool.id]).map(tool => ({ id: tool.id, name: tool.name, about: tool.about, href: () => tool.url }))
  }
];

// Positions of the nodes of every layout, a file per graph
const pictures = new Map(quality.graphs.map(graph => [graph.id, fetch(`./${graph.id}.json`).then(response => {
  if (!response.ok) throw new Error(`${response.status} for the layouts of ${graph.title}`);
  return response.json();
})]));
const canvases = new Set();

graphSelect.add(new Option('All six', ALL));
quality.graphs.forEach(graph => graphSelect.add(new Option(graph.title, graph.id)));
measures.forEach(measure => measureSelect.add(new Option(measure.title, measure.key)));
// A narrow screen has no room for seven columns: it starts with one graph
graphSelect.value = known(graphSelect, query.get('graph')) || (window.matchMedia('(max-width: 859px)').matches ? quality.graphs[0].id : ALL);
measureSelect.value = known(measureSelect, query.get('by')) || measures[0].key;
[graphSelect, measureSelect].forEach(select => select.addEventListener('change', () => {
  query.set('graph', graphSelect.value);
  query.set('by', measureSelect.value);
  window.history.replaceState(null, '', `?${query}`);
  show();
}));

fill('graphs', quality.graphs.length === 6 ? 'six' : quality.graphs.length);
fill('runs', quality.runs);
fill('seconds', quality.watchSeconds);
document.querySelector('#generated').textContent = `Measured on ${new Intl.DateTimeFormat('en', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(quality.generated))}.`;
document.querySelector('#measures').append(...measures.flatMap(measure => [
  element('dt', {}, measure.title),
  element('dd', {}, `${measure.about} ${measure.better === 'less' ? 'Less is better.' : 'More is better.'}`)
]));
// Colors of the pictures come from the page, which follows the system
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => canvases.forEach(canvas => canvas.draw()));

show();

function show() {
  const measure = measures.find(candidate => candidate.key === measureSelect.value);
  const graph = quality.graphs.find(candidate => candidate.id === graphSelect.value);
  canvases.clear();
  document.querySelector('#about').textContent = graph
    ? `${graph.title}: ${numberFormat.format(graph.nodes)} nodes, ${numberFormat.format(graph.links)} links. ${graph.about}`
    : 'Libraries are in the order of the average over the graphs, the best first.';
  results.replaceChildren(graph ? cardsOf(graph, measure) : matrixOf(measure));
}

/** Libraries in rows, graphs in columns, the chosen number under every picture */
function matrixOf(measure) {
  const matrix = element('div', { className: 'matrix' });
  matrix.style.setProperty('--graphs', quality.graphs.length);
  matrix.append(
    element('div', { className: 'head name' }, 'Library'),
    ...quality.graphs.map(graph => element('div', { className: 'head' },
      graph.title, element('small', {}, `${numberFormat.format(graph.nodes)} nodes, ${numberFormat.format(graph.links)} links`))),
    element('div', { className: 'head average' }, 'Average', element('small', {}, measure.title.toLowerCase()))
  );

  for (const group of groups) {
    if (!group.rows.length) continue;
    if (group.title) matrix.append(element('div', { className: 'divider' }, group.title));
    for (const row of sorted(group, measure, numbers => averageOf(numbers, measure))) {
      const numbers = group.numbers[row.id] || {};
      const average = averageOf(numbers, measure);
      matrix.append(
        element('div', { className: 'name' }, nameOf(row)),
        ...quality.graphs.map(graph => element('a', { className: 'cell', href: row.href(graph), title: summaryOf(numbers[graph.id]) },
          pictureOf(graph, group, row),
          element('span', {}, valueOf(numbers[graph.id], measure)))),
        element('div', { className: 'average' }, average == null ? '—' : measure.format(average))
      );
    }
  }
  return element('div', { className: 'matrix-scroll' }, matrix);
}

/** One graph: a larger picture of every layout with all of its numbers */
function cardsOf(graph, measure) {
  const sections = [];
  for (const group of groups) {
    if (!group.rows.length) continue;
    if (group.title) sections.push(element('h3', {}, group.title));
    sections.push(element('div', { className: 'layouts' }, sorted(group, measure, numbers => valueIn(numbers[graph.id], measure)).map(row => {
      const numbers = group.numbers[row.id]?.[graph.id];
      return element('div', { className: 'layout' },
        element('a', { href: row.href(graph) }, pictureOf(graph, group, row)),
        element('div', { className: 'name' }, nameOf(row)),
        numbers && !numbers.failed
          ? element('dl', {}, measures.flatMap(one => [
            element('dt', { className: one === measure ? 'chosen' : '' }, one.title),
            element('dd', { className: one === measure ? 'chosen' : '' }, valueOf(numbers, one))
          ]))
          : element('p', { className: 'note' }, numbers ? `No layout: ${numbers.failed}.` : 'Not measured.'),
        numbers && numbers.settled === false
          ? element('p', { className: 'note' }, `Still moving after ${quality.watchSeconds} seconds.`) : ''
      );
    })));
  }
  return element('div', {}, sections);
}

// Rows of a group, the best first. Rows without a number go last.
function sorted(group, measure, numberOf) {
  const direction = measure.better === 'less' ? 1 : -1;
  return [...group.rows].sort((a, b) => {
    const x = numberOf(group.numbers[a.id] || {});
    const y = numberOf(group.numbers[b.id] || {});
    if (x == null || y == null) return (x == null) - (y == null);
    return (x - y) * direction;
  });
}

function nameOf(row) {
  const [owner, name] = row.name.includes('/') ? row.name.split('/') : ['', row.name];
  const label = element('span', { title: row.about || '' }, owner ? element('span', { className: 'owner' }, `${owner}/`) : '', name);
  return label;
}

// The number of a layout by a measure. A layout in space has no crossings.
function valueIn(numbers, measure) {
  if (!numbers || numbers.failed) return null;
  return measure.value(numbers);
}

function valueOf(numbers, measure) {
  if (!numbers) return '—';
  if (numbers.failed) return 'no layout';
  const value = measure.value(numbers);
  return value == null ? 'in space' : measure.format(value);
}

// The average over all graphs, when the library has a number for every one
function averageOf(numbers, measure) {
  const values = quality.graphs.map(graph => valueIn(numbers[graph.id], measure));
  if (values.some(value => value == null)) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function summaryOf(numbers) {
  if (!numbers) return '';
  if (numbers.failed) return `No layout: ${numbers.failed}`;
  return measures.map(measure => `${measure.title}: ${valueOf(numbers, measure)}`).join('\n');
}

/** A canvas that draws the layout of a row when its positions arrive */
function pictureOf(graph, group, row) {
  const canvas = element('canvas', { className: 'picture' });
  canvas.draw = () => {};
  canvases.add(canvas);
  pictures.get(graph.id).then(file => {
    const positions = file[group.layouts]?.[row.id];
    if (!positions) return;
    canvas.draw = () => draw(canvas, positions, file.links);
    // The size of a canvas comes from the stylesheet: draw when it is known
    new ResizeObserver(() => canvas.draw()).observe(canvas);
  }, () => {});
  return canvas;
}

// Positions are whole numbers in a square of 1000, links are pairs of node numbers
function draw(canvas, positions, links) {
  const size = canvas.clientWidth;
  if (!size) return;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = canvas.height = Math.round(size * ratio);
  const context = canvas.getContext('2d');
  const margin = 5;
  const scale = (size - 2 * margin) / 1000 * ratio;
  const at = index => [margin * ratio + positions[index * 2] * scale, margin * ratio + positions[index * 2 + 1] * scale];
  const color = getComputedStyle(canvas).color;
  const nodes = positions.length / 2;

  // Many links make a picture darker than a few do
  context.globalAlpha = links.length > 1200 ? 0.3 : links.length > 400 ? 0.45 : 0.6;
  context.strokeStyle = color;
  context.lineWidth = (size > 160 ? 0.8 : 0.6) * ratio;
  context.beginPath();
  for (let i = 0; i < links.length; i += 2) {
    context.moveTo(...at(links[i]));
    context.lineTo(...at(links[i + 1]));
  }
  context.stroke();

  context.globalAlpha = 1;
  context.fillStyle = color;
  const radius = (size > 160 ? 1.6 : 1.1) * (nodes > 200 ? 0.8 : 1) * ratio;
  context.beginPath();
  for (let index = 0; index < nodes; index++) {
    const [x, y] = at(index);
    context.moveTo(x + radius, y);
    context.arc(x, y, radius, 0, 2 * Math.PI);
  }
  context.fill();
}

function known(select, value) {
  return [...select.options].some(option => option.value === value) ? value : '';
}

function fill(name, value) {
  document.querySelectorAll(`[data-fill="${name}"]`).forEach(span => { span.textContent = value; });
}

function element(tag, properties = {}, ...children) {
  const created = Object.assign(document.createElement(tag), properties);
  created.append(...children.flat());
  return created;
}
