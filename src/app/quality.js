/**
 * The page about the quality of layouts: the same graphs laid out by every
 * library, as pictures with numbers under them. The numbers are made by
 * scripts/quality.js (data/quality.json), the pictures are drawn here from
 * the positions that the script saved (public/quality/<graph>.json).
 */
import libraries, { demoAddress } from './libraries.js';
import { measures, quality } from './qualityData.js';
import { layoutPicture } from './picture.js';
import tools from '../data/offline/tools.json';

const ALL = 'all';
// What the rows of the matrix can be sorted by, next to the graphs
const AVERAGE = 'average';
const NAME = 'name';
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
      home: `../${demoAddress(library.example)}`,
      // The live demo of the library with a graph of this page
      href: graph => `../${demoAddress(library.example)}&${graph.query}`
    }))
  },
  {
    title: 'Not on the list',
    numbers: quality.offline,
    layouts: 'offline',
    rows: tools.filter(tool => quality.offline[tool.id])
      .map(tool => ({ id: tool.id, name: tool.name, about: tool.about, home: tool.url, href: () => tool.url }))
  }
];

// Positions of the nodes of every layout, a file per graph
const pictures = new Map(quality.graphs.map(graph => [graph.id, fetch(`./${graph.id}.json`).then(response => {
  if (!response.ok) throw new Error(`${response.status} for the layouts of ${graph.title}`);
  return response.json();
})]));

graphSelect.add(new Option('All six', ALL));
quality.graphs.forEach(graph => graphSelect.add(new Option(graph.title, graph.id)));
measures.forEach(measure => measureSelect.add(new Option(measure.title, measure.key)));
graphSelect.value = known(graphSelect, query.get('graph')) || ALL;
measureSelect.value = known(measureSelect, query.get('by')) || measures[0].key;
[graphSelect, measureSelect].forEach(select => select.addEventListener('change', show));

// The order of the rows of the matrix: by a graph, by the average or by the
// name. The best first, unless it is reversed.
const sort = {
  key: [NAME, AVERAGE, ...quality.graphs.map(graph => graph.id)].find(key => key === query.get('sort')) || AVERAGE,
  reversed: query.get('order') === 'reverse'
};

fill('graphs', quality.graphs.length === 6 ? 'six' : quality.graphs.length);
fill('runs', quality.runs);
fill('seconds', quality.watchSeconds);
document.querySelector('#generated').textContent = `Measured on ${new Intl.DateTimeFormat('en', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(quality.generated))}.`;
document.querySelector('#measures').append(...measures.flatMap(measure => [
  element('dt', {}, measure.title),
  element('dd', {}, `${measure.about} ${measure.better === 'less' ? 'Less is better.' : 'More is better.'}`)
]));
show();

function show() {
  const measure = measures.find(candidate => candidate.key === measureSelect.value);
  const graph = quality.graphs.find(candidate => candidate.id === graphSelect.value);
  remember();
  document.querySelector('#about').replaceChildren(
    `${measure.brief} ${measure.better === 'less' ? 'Less is better.' : 'More is better.'} `,
    element('a', { href: '#numbers' }, 'What the numbers mean')
  );
  document.querySelector('#order').textContent = graph
    ? `${graph.title}: ${numberFormat.format(graph.nodes)} nodes, ${numberFormat.format(graph.links)} links. ${graph.about}`
    : `The libraries are in the order of ${orderName(measure)}. Tap or click the head of a column to sort by it.`;
  results.replaceChildren(graph ? cardsOf(graph, measure) : matrixOf(measure));
}

// The address of the page says what it shows, so that it can be shared
function remember() {
  query.set('graph', graphSelect.value);
  query.set('by', measureSelect.value);
  if (sort.key === AVERAGE) query.delete('sort');
  else query.set('sort', sort.key);
  if (sort.reversed) query.set('order', 'reverse');
  else query.delete('order');
  window.history.replaceState(null, '', `?${query}${window.location.hash}`);
}

function sortBy(key) {
  sort.reversed = sort.key === key ? !sort.reversed : false;
  sort.key = key;
  show();
}

function orderName(measure) {
  if (sort.key === NAME) return sort.reversed ? 'their names, Z to A' : 'their names';
  const graph = quality.graphs.find(candidate => candidate.id === sort.key);
  const what = graph ? `${measure.title.toLowerCase()} on ${graph.title}` : `the average ${measure.title.toLowerCase()} over the graphs`;
  return `${what}, the ${sort.reversed ? 'worst' : 'best'} first`;
}

/** Libraries in rows, graphs in columns, the chosen number under every picture */
function matrixOf(measure) {
  const matrix = element('div', { className: 'matrix' });
  matrix.style.setProperty('--graphs', quality.graphs.length);
  // A wide screen has the rows as rows of one table. A narrow one shows a row
  // as a block: the name and the average over six small pictures.
  const rowOf = (className, ...cells) => element('div', { className: `row ${className}` }, ...cells);
  matrix.append(rowOf('heads',
    headOf(NAME, measure, 'Library'),
    ...quality.graphs.map(graph => headOf(graph.id, measure, graph.title,
      `${numberFormat.format(graph.nodes)} nodes, ${numberFormat.format(graph.links)} links`, graph.short)),
    headOf(AVERAGE, measure, 'Average', measure.title.toLowerCase())
  ));

  for (const group of groups) {
    if (!group.rows.length) continue;
    if (group.title) matrix.append(element('div', { className: 'divider' }, group.title));
    for (const row of matrixRows(group, measure)) {
      const numbers = group.numbers[row.id] || {};
      const average = averageOf(numbers, measure);
      matrix.append(rowOf('',
        element('div', { className: 'name' }, nameOf(row)),
        ...quality.graphs.map(graph => element('a', { className: 'cell', href: row.href(graph), title: summaryOf(numbers[graph.id]) },
          pictureOf(graph, group, row),
          element('span', { className: sort.key === graph.id ? 'chosen' : '' }, valueOf(numbers[graph.id], measure)))),
        element('div', { className: `average${sort.key === AVERAGE ? ' chosen' : ''}` }, average == null ? '—' : measure.format(average))
      ));
    }
  }
  return matrix;
}

// The head of a column of the matrix: a click sorts the rows by the column,
// one more click reverses them. `short` is a title for a column of a phone.
function headOf(key, measure, title, details, short) {
  const button = element('button', { type: 'button' },
    short ? [element('span', { className: 'full' }, title), element('span', { className: 'short', ariaHidden: 'true' }, short)] : title);
  button.addEventListener('click', () => sortBy(key));
  const head = element('div', { className: `head ${key === NAME || key === AVERAGE ? key : ''}` },
    button, details ? element('small', {}, details) : '');
  if (sort.key === key) {
    // The arrow shows where the numbers grow, as it does in the list of libraries
    const bestIsSmall = key === NAME || measure.better === 'less';
    head.dataset.order = bestIsSmall !== sort.reversed ? 'ascending' : 'descending';
    button.setAttribute('aria-pressed', 'true');
    button.title = 'The rows are sorted by this column. Reverse the order';
  } else {
    button.title = 'Sort the rows by this column';
  }
  return head;
}

function matrixRows(group, measure) {
  if (sort.key === NAME) {
    const rows = [...group.rows].sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
    return sort.reversed ? rows.reverse() : rows;
  }
  const numberOf = sort.key === AVERAGE ? numbers => averageOf(numbers, measure) : numbers => valueIn(numbers[sort.key], measure);
  return sorted(group, measure, numberOf, sort.reversed);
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
          ? element('p', { className: 'note' }, `Still ${numbers.improving ? 'getting better' : 'moving'} after ${quality.watchSeconds} seconds.`) : ''
      );
    })));
  }
  return element('div', {}, sections);
}

// Rows of a group, the best first unless reversed. Rows without a number go last.
function sorted(group, measure, numberOf, reversed = false) {
  const direction = (measure.better === 'less' ? 1 : -1) * (reversed ? -1 : 1);
  return [...group.rows].sort((a, b) => {
    const x = numberOf(group.numbers[a.id] || {});
    const y = numberOf(group.numbers[b.id] || {});
    if (x == null || y == null) return (x == null) - (y == null);
    return (x - y) * direction;
  });
}

function nameOf(row) {
  const [owner, name] = row.name.includes('/') ? row.name.split('/') : ['', row.name];
  // To the demo of a library, or to the website of a tool that is not on the list
  return element('a', { href: row.home, title: row.about || '' }, owner ? element('span', { className: 'owner' }, `${owner}/`) : '', name);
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
  return value == null ? measure.missing || '—' : measure.format(value);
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
  return layoutPicture(pictures.get(graph.id).then(file => ({ positions: file[group.layouts]?.[row.id], links: file.links })));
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
