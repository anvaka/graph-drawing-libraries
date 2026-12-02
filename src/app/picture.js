/**
 * A picture of a layout: its nodes and straight links on a canvas. Every
 * layout is drawn in the same way, so a picture shows where a library put
 * the nodes and nothing of its style.
 *
 * The positions come from scripts/quality.js (public/quality/<graph>.json):
 * whole numbers in a square of 1000, `[x, y, x, y, ...]` in the order of the
 * nodes. Links are pairs of node numbers, `[from, to, from, to, ...]`.
 */

/**
 * Creates the canvas of a picture. `layout` is a promise of
 * `{ positions, links }`: the canvas stays empty until it is there, and when
 * it has no positions.
 */
export function layoutPicture(layout) {
  const canvas = Object.assign(document.createElement('canvas'), { className: 'picture' });
  canvas.draw = () => {};
  layout.then(({ positions, links } = {}) => {
    if (!positions) return;
    canvas.draw = () => draw(canvas, positions, links);
    // The size of a canvas comes from the stylesheet: draw when it is known
    new ResizeObserver(() => canvas.draw()).observe(canvas);
  }, () => {});
  return canvas;
}

// The color of a picture comes from the page, which follows the system
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  document.querySelectorAll('canvas.picture').forEach(canvas => canvas.draw?.());
});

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
  // A small picture has thinner links and smaller nodes, or it is a blot
  context.lineWidth = (size > 160 ? 0.8 : size > 80 ? 0.6 : 0.4) * ratio;
  context.beginPath();
  for (let i = 0; i < links.length; i += 2) {
    context.moveTo(...at(links[i]));
    context.lineTo(...at(links[i + 1]));
  }
  context.stroke();

  context.globalAlpha = 1;
  context.fillStyle = color;
  const radius = (size > 160 ? 1.6 : Math.max(0.5, Math.min(1.1, size / 90))) * (nodes > 200 ? 0.8 : 1) * ratio;
  context.beginPath();
  for (let index = 0; index < nodes; index++) {
    const [x, y] = at(index);
    context.moveTo(x + radius, y);
    context.arc(x, y, radius, 0, 2 * Math.PI);
  }
  context.fill();
}
