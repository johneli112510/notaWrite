// Verovio wrapper. Verovio does the engraving - beaming, spacing, collision
// avoidance, page layout - which is the one part of this app nobody should
// be writing by hand.

// Vendored, not fetched from a CDN: the app has to engrave offline on an iPad,
// and Cloudflare serves this from the edge at no egress cost. The CDN is only
// a fallback for a deploy where the vendor file is missing.
const VEROVIO_LOCAL = './vendor/verovio-toolkit-wasm.js';
const VEROVIO_CDN = 'https://cdn.jsdelivr.net/npm/verovio@6.4.1/dist/verovio-toolkit-wasm.js';

let loading = null;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const el = document.createElement('script');
    el.src = src;
    el.onload = resolve;
    el.onerror = () => reject(new Error(`Could not load ${src}`));
    document.head.appendChild(el);
  });
}

export async function loadVerovio() {
  if (loading) return loading;
  loading = (async () => {
    if (!window.verovio) {
      try {
        await loadScript(new URL(VEROVIO_LOCAL, document.baseURI).href);
      } catch (_) {
        await loadScript(VEROVIO_CDN);
      }
    }
    const mod = window.verovio.module;
    if (!mod.calledRun) {
      await new Promise((resolve) => {
        const previous = mod.onRuntimeInitialized;
        mod.onRuntimeInitialized = () => { if (previous) previous(); resolve(); };
      });
    }
    return window.verovio;
  })();
  return loading;
}

export class Engraver {
  constructor() {
    this.toolkit = null;
    this.pageCount = 0;
    this.timemap = [];
  }

  async init() {
    const verovio = await loadVerovio();
    this.toolkit = new verovio.toolkit();
    this.setLayout({});
    return this;
  }

  // scale is held roughly constant so notation stays a comfortable size, and
  // the page width follows the container - a narrow screen gets fewer bars per
  // system rather than smaller notes.
  setLayout({ width = 1400, scale = 68, wideBars=false, staves = 1 } = {}) {
    // Four staves can breathe; twelve cannot, or the page runs for a mile.
    const staffGap = staves > 8 ? 4 : staves > 4 ? 6 : 10;
    this.toolkit.setOptions({
      scale,
      pageWidth: Math.round(width * (100 / scale)),
      pageHeight: 60000,
      adjustPageHeight: true,
      adjustPageWidth: false,
      breaks: wideBars?'encoded':'auto',
      // Always justify the final system. Correct for print, wrong for an
      // editor, where a half-empty last line reads as a bug.
      minLastJustification: 0,
      measureMinWidth: 20,
      footer: 'none',
      header: 'none',
      svgViewBox: true,
      svgHtml5: true,
      svgRemoveXlink: false,
      spacingStaff: staffGap,
      spacingSystem: staves > 4 ? 12 : 8,
      pageMarginTop: 90,
      pageMarginBottom: 90,
      pageMarginLeft: 60,
      pageMarginRight: 60,
      condense: 'none',
    });
  }

  load(mei) {
    const ok = this.toolkit.loadData(mei);
    if (!ok) throw new Error(`Verovio rejected the score: ${this.toolkit.getLog()}`);
    this.pageCount = this.toolkit.getPageCount();
    return ok;
  }

  renderPage(n = 1) { return this.toolkit.renderToSVG(n); }

  // Onset times in milliseconds, keyed by the model ids we put in the MEI.
  buildTimemap() {
    this.timemap = this.toolkit.renderToTimemap({ includeMeasures: true, includeRests: true }) || [];
    return this.timemap;
  }

  get log() { return this.toolkit ? this.toolkit.getLog().trim() : ''; }
}

// The five staff lines, read straight out of what Verovio drew, so pitch
// placement can never drift from the rendering.
export function staffGeometry(staffEl) {
  const lines = [...staffEl.children]
    .filter((c) => c.tagName.toLowerCase() === 'path')
    .map((p) => {
      const d = p.getAttribute('d') || '';
      const m = d.match(/M\s*(-?[\d.]+)\s+(-?[\d.]+)/);
      return m ? parseFloat(m[2]) : null;
    })
    .filter((y) => y !== null)
    .sort((a, b) => a - b);

  if (lines.length < 2) return null;
  const topY = lines[0];
  const bottomY = lines[lines.length - 1];
  const gap = (bottomY - topY) / (lines.length - 1);
  return { lines, topY, bottomY, gap, halfStep: gap / 2 };
}

// Turn a point in the page into a point in the staff's own coordinate space.
export function toStaffSpace(staffEl, clientX, clientY) {
  const ctm = staffEl.getScreenCTM();
  if (!ctm) return null;
  const inv = ctm.inverse();
  const pt = new DOMPoint(clientX, clientY).matrixTransform(inv);
  return { x: pt.x, y: pt.y };
}
