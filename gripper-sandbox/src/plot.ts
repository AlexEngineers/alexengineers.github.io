import { LINK_MM, evaluateGrip, slipPointMm } from './physics';

const SVG = 'http://www.w3.org/2000/svg';
const MARGIN = { top: 18, right: 14, bottom: 34, left: 34 };
const X_TICKS = [30, 40, 50, 60, 70, 80, 90, 100];

interface Measure {
  title: string;
  unit: string;
  ticks: number[];
  decimals: number;
  value(linkMm: number): number;
}

const MEASURES: Measure[] = [
  {
    title: 'Max opening',
    unit: 'mm',
    ticks: [0, 50, 100, 150, 200],
    decimals: 1,
    value: (linkMm) => evaluateGrip(linkMm).maxOpeningMm,
  },
  {
    title: 'Force per finger',
    unit: 'N',
    ticks: [0, 5, 10, 15, 20],
    decimals: 2,
    value: (linkMm) => evaluateGrip(linkMm).forcePerFingerN,
  },
];

function draw<K extends keyof SVGElementTagNameMap>(
  parent: Element,
  tag: K,
  attributes: Record<string, string | number>,
  text?: string,
): SVGElementTagNameMap[K] {
  const element = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
  if (text !== undefined) element.textContent = text;
  parent.append(element);
  return element;
}

/** Two charts that share the link length axis: opening rises while force falls. */
export class TradeoffPlot {
  private readonly charts: Chart[];
  private linkMm: number = LINK_MM.initial;

  constructor(container: HTMLElement) {
    this.charts = MEASURES.map(
      (measure) => new Chart(container, measure, (linkMm) => this.hover(linkMm)),
    );
    new ResizeObserver(() => {
      for (const chart of this.charts) {
        chart.layout();
        chart.mark(this.linkMm);
      }
    }).observe(container);
  }

  setLink(linkMm: number) {
    this.linkMm = linkMm;
    for (const chart of this.charts) chart.mark(linkMm);
  }

  private hover(linkMm: number | null) {
    for (const chart of this.charts) chart.inspect(linkMm);
  }
}

class Chart {
  private readonly svg: SVGSVGElement;
  private readonly tip = document.createElement('div');
  private marker!: SVGGElement;
  private crosshair!: SVGGElement;
  private width = 0;
  private height = 0;

  constructor(
    private readonly container: HTMLElement,
    private readonly measure: Measure,
    onHover: (linkMm: number | null) => void,
  ) {
    const figure = document.createElement('figure');
    const caption = document.createElement('figcaption');
    caption.textContent = `${measure.title} (${measure.unit})`;
    this.svg = document.createElementNS(SVG, 'svg');
    this.svg.setAttribute('role', 'img');
    const [from, to] = [LINK_MM.min, LINK_MM.max].map(
      (linkMm) => `${measure.value(linkMm).toFixed(1)} ${measure.unit} at ${linkMm} mm`,
    );
    this.svg.setAttribute(
      'aria-label',
      `${measure.title} against link length: ${from}, ${to}. The box slips above ${slipPointMm().toFixed(1)} mm.`,
    );
    this.tip.className = 'plot-tip';
    this.tip.hidden = true;
    figure.append(caption, this.svg, this.tip);
    this.container.append(figure);

    this.svg.addEventListener('pointermove', (event) => {
      const px = event.clientX - this.svg.getBoundingClientRect().left;
      const share = (px - MARGIN.left) / (this.width - MARGIN.left - MARGIN.right);
      const linkMm = Math.round(LINK_MM.min + share * (LINK_MM.max - LINK_MM.min));
      onHover(Math.min(LINK_MM.max, Math.max(LINK_MM.min, linkMm)));
    });
    this.svg.addEventListener('pointerleave', () => onHover(null));
  }

  layout() {
    this.width = this.svg.clientWidth;
    this.height = this.svg.clientHeight;
    if (!this.width || !this.height) return;
    const { svg, width, height, measure } = this;
    svg.replaceChildren();
    const right = width - MARGIN.right;
    const bottom = height - MARGIN.bottom;

    for (const tick of measure.ticks) {
      const y = this.y(tick);
      draw(svg, 'line', { class: 'grid', x1: MARGIN.left, x2: right, y1: y, y2: y });
      draw(svg, 'text', { class: 'tick', x: MARGIN.left - 7, y: y + 4, 'text-anchor': 'end' }, `${tick}`);
    }
    for (const tick of X_TICKS) {
      draw(svg, 'text', { class: 'tick', x: this.x(tick), y: bottom + 15, 'text-anchor': 'middle' }, `${tick}`);
    }
    draw(svg, 'text', { class: 'tick', x: (MARGIN.left + right) / 2, y: height - 4, 'text-anchor': 'middle' }, 'Link length L (mm)');

    if (measure.unit === 'N') {
      const required = evaluateGrip(LINK_MM.initial).requiredForceN;
      const y = this.y(required);
      draw(svg, 'line', { class: 'reference', x1: MARGIN.left, x2: right, y1: y, y2: y });
      draw(svg, 'text', { class: 'note', x: MARGIN.left + 6, y: y + 15 }, `Needed ${required.toFixed(2)} N`);
    }

    const slip = slipPointMm();
    const slipX = this.x(slip);
    draw(svg, 'line', { class: 'reference', x1: slipX, x2: slipX, y1: MARGIN.top, y2: bottom });
    draw(svg, 'text', { class: 'note', x: slipX, y: MARGIN.top - 6, 'text-anchor': 'middle' }, `Slip point ${slip.toFixed(1)} mm`);

    const points: string[] = [];
    for (let linkMm = LINK_MM.min; linkMm <= LINK_MM.max; linkMm++) {
      points.push(`${this.x(linkMm).toFixed(1)},${this.y(measure.value(linkMm)).toFixed(1)}`);
    }
    draw(svg, 'polyline', { class: 'series', points: points.join(' ') });

    const slipY = this.y(measure.value(slip));
    draw(svg, 'path', { class: 'slip-mark', d: `M${slipX} ${slipY - 6}l6 6l-6 6l-6 -6z` });

    this.crosshair = draw(svg, 'g', { visibility: 'hidden' });
    draw(this.crosshair, 'line', { class: 'crosshair', y1: MARGIN.top, y2: bottom });
    draw(this.crosshair, 'circle', { class: 'inspect', r: 4 });
    this.marker = draw(svg, 'g', {});
    draw(this.marker, 'circle', { class: 'current', r: 5.5 });
  }

  /** Moves the dot that shows the slider's link length. */
  mark(linkMm: number) {
    if (!this.width) return;
    const y = this.y(this.measure.value(linkMm));
    this.marker.setAttribute('transform', `translate(${this.x(linkMm)} ${y})`);
  }

  inspect(linkMm: number | null) {
    if (!this.width) return;
    this.crosshair.setAttribute('visibility', linkMm === null ? 'hidden' : 'visible');
    this.tip.hidden = linkMm === null;
    if (linkMm === null) return;

    const value = this.measure.value(linkMm);
    const x = this.x(linkMm);
    const y = this.y(value);
    const [line, dot] = this.crosshair.children;
    line.setAttribute('x1', String(x));
    line.setAttribute('x2', String(x));
    dot.setAttribute('cx', String(x));
    dot.setAttribute('cy', String(y));

    const strong = document.createElement('strong');
    strong.textContent = `${value.toFixed(this.measure.decimals)} ${this.measure.unit}`;
    this.tip.replaceChildren(
      strong,
      ` at ${linkMm} mm, ${evaluateGrip(linkMm).held ? 'holds' : 'slips'}`,
    );
    const captionHeight =
      this.svg.getBoundingClientRect().top - this.tip.parentElement!.getBoundingClientRect().top;
    const leftSide = x > this.width / 2;
    this.tip.style.left = `${x + (leftSide ? -10 : 10)}px`;
    this.tip.style.top = `${captionHeight + MARGIN.top + 4}px`;
    this.tip.style.transform = leftSide ? 'translateX(-100%)' : '';
  }

  private x(linkMm: number): number {
    const share = (linkMm - LINK_MM.min) / (LINK_MM.max - LINK_MM.min);
    return MARGIN.left + share * (this.width - MARGIN.left - MARGIN.right);
  }

  private y(value: number): number {
    const share = value / this.measure.ticks[this.measure.ticks.length - 1];
    return this.height - MARGIN.bottom - share * (this.height - MARGIN.top - MARGIN.bottom);
  }
}
