// Print on every device (owner 09-12-2026 "print option in mobile not working").
// An iPhone/iPad home-screen app ignores window.print(), so there the page is turned into a PDF (using the page's own
// print styles and paper size) and handed to the share sheet, which has Print, Save to Files and WhatsApp.
// Everywhere else the normal print dialog opens.

export type PrintSpec = {
  name: string;                     // file name without .pdf
  w: number; h: number;             // paper in mm
  margin?: number;                  // mm
  pages?: string;                   // selector: each match starts a new page (labels, challans); default the whole <main>
};

/** iOS home-screen web apps: window.print() silently does nothing there. */
export function printBlocked(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone === true
    || (typeof matchMedia !== 'undefined' && matchMedia('(display-mode: standalone)').matches);
  return ios && standalone;
}

export async function printDoc(spec: PrintSpec): Promise<void> {
  if (!printBlocked() && !new URLSearchParams(location.search).has('pdf')) { window.print(); return; }
  const cover = document.createElement('div');
  cover.setAttribute('style', 'position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;background:rgba(255,255,255,.96);font:600 18px system-ui;color:#0f172a');
  cover.textContent = 'Making PDF…';
  document.body.appendChild(cover);
  let file: File;
  try { file = await makePdf(spec); }
  catch (e) { cover.remove(); alert(`Could not make the PDF: ${(e as Error).message}`); return; }
  cover.remove();
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.share && nav.canShare?.({ files: [file] })) {
    try { await nav.share({ files: [file], title: spec.name }); return; }
    catch (e) { if ((e as Error).name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(file);                  // no share sheet: open the PDF (it has its own share/print button)
  const a = document.createElement('a'); a.href = url; a.download = file.name; a.target = '_blank';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** where a tall sheet is cut into pages: never through a block that fits on one page (a machine's entry, a row, the signatures), but just above it.
 *  An entry longer than a page is cut between its rows. All numbers in the same unit; answers the start of each page. (owner 26-12-2026: the iPhone PDF cut lines in half) */
export function pageStarts(total: number, page: number, blocks: [top: number, bottom: number][]): number[] {
  const starts = [0]; const fits = blocks.filter(([a, z]) => z - a <= page && z > a);
  for (let top = 0; top + page < total - 0.5;) {
    let cut = top + page;
    for (;;) { const hit = fits.filter(([a, z]) => a < cut - 0.5 && z > cut + 0.5 && a > top + 0.5); if (!hit.length) break; cut = Math.min(...hit.map(([a]) => a)); }
    starts.push(cut); top = cut;
  }
  return starts;
}

/** what must stay whole on a page: everything its own print style keeps whole, plus rows, list items, paragraphs, headings and pictures */
function keepWhole(el: HTMLElement): [number, number][] {
  const y0 = el.getBoundingClientRect().top;
  return Array.from(el.querySelectorAll<HTMLElement>('*')).filter((x) => /^(TR|LI|P|H1|H2|H3|DL|IMG|FIGURE)$/.test(x.tagName) || getComputedStyle(x).breakInside.startsWith('avoid'))
    .map((x) => { const r = x.getBoundingClientRect(); return [r.top - y0, r.bottom - y0] as [number, number]; });
}

/** the page as it prints: every @media print rule applied to the screen for a moment, then each page drawn to an image */
export async function makePdf(spec: PrintSpec): Promise<File> {
  const { domToCanvas } = await import('modern-screenshot');
  const m = spec.margin ?? 0; const cw = spec.w - 2 * m; const ch = spec.h - 2 * m;
  const css: string[] = [];
  const walk = (rules: CSSRuleList, inPrint: boolean) => {
    for (const r of Array.from(rules)) {
      if (r instanceof CSSMediaRule) { const t = r.media.mediaText; walk(r.cssRules, inPrint || (/\bprint\b/.test(t) && !/\bscreen\b/.test(t))); }
      else if (inPrint && r instanceof CSSStyleRule) css.push(r.cssText);
      else if ('cssRules' in r && (r as CSSGroupingRule).cssRules?.length) walk((r as CSSGroupingRule).cssRules, inPrint);   // @layer / @supports
    }
  };
  for (const s of Array.from(document.styleSheets)) { try { walk(s.cssRules, false); } catch { /* other-origin sheet */ } }
  const tmp = document.createElement('style'); tmp.textContent = css.join('\n'); document.head.appendChild(tmp);
  // the dark palette is for the screen only: without this a phone in dark mode drew light grey words on the white page
  const theme = document.documentElement.dataset.theme; document.documentElement.dataset.theme = 'light';
  const main = document.querySelector('main') as HTMLElement | null;
  const old = main?.getAttribute('style') ?? null;
  if (main) main.style.cssText += `;width:${cw}mm!important;max-width:none!important;padding:0!important;margin:0!important`;
  try {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await document.fonts?.ready;
    const els = spec.pages ? Array.from(document.querySelectorAll<HTMLElement>(spec.pages)) : main ? [main] : [];
    if (!els.length) throw new Error('nothing to print');
    const pages: { jpg: Uint8Array; pw: number; ph: number; x: number; y: number; w: number; h: number }[] = [];
    const pxmm = 25.4 / 96;
    for (const el of els) {
      const wmm = Math.min(cw, el.offsetWidth * pxmm);
      const scale = Math.min(4, Math.max(2, 2400 / Math.max(1, el.offsetWidth)));   // ~300 dpi on A4, sharper on small labels
      const canvas = await domToCanvas(el, { scale, backgroundColor: '#ffffff' });
      const perMm = canvas.width / wmm; const sliceH = Math.floor(ch * perMm); const k = canvas.height / Math.max(1, el.offsetHeight);
      const starts = canvas.height > sliceH ? pageStarts(canvas.height, sliceH, keepWhole(el).map(([a, z]) => [Math.floor(a * k), Math.ceil(z * k)])).map(Math.floor) : [0];
      for (const [i, top] of starts.entries()) {
        const hpx = Math.min(sliceH, (starts[i + 1] ?? canvas.height) - top);
        if (top > 0 && hpx < perMm * 2) break;                       // a sliver of blank edge
        const c = document.createElement('canvas'); c.width = canvas.width; c.height = hpx;
        const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(canvas, 0, -top);
        pages.push({ jpg: jpegBytes(c), pw: spec.w, ph: spec.h, x: m, y: m, w: wmm, h: hpx / perMm });
      }
    }
    return new File([pdf(pages, c2px(pages))], `${spec.name.replace(/[\\/:*?"<>|]+/g, '-')}.pdf`, { type: 'application/pdf' });
  } finally {
    tmp.remove(); if (theme == null) delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = theme;
    if (main) { if (old == null) main.removeAttribute('style'); else main.setAttribute('style', old); }
  }
}

const sizes = new WeakMap<Uint8Array, [number, number]>();
function jpegBytes(c: HTMLCanvasElement): Uint8Array {
  const b64 = c.toDataURL('image/jpeg', 0.92).split(',')[1]; const s = atob(b64);
  const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  sizes.set(u, [c.width, c.height]); return u;
}
const c2px = (p: { jpg: Uint8Array }[]) => p.map((x) => sizes.get(x.jpg)!);

/** a minimal PDF: one JPEG per page, placed in mm */
function pdf(pages: { jpg: Uint8Array; pw: number; ph: number; x: number; y: number; w: number; h: number }[], px: [number, number][]): Blob {
  const pt = (mm: number) => +(mm * 72 / 25.4).toFixed(3);
  const enc = new TextEncoder(); const parts: Uint8Array[] = []; const offs: number[] = []; let len = 0;
  const put = (x: string | Uint8Array) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
  const n = pages.length; const kids = pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ');
  put('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const obj = (id: number, body: () => void) => { offs[id] = len; put(`${id} 0 obj\n`); body(); put('\nendobj\n'); };
  obj(1, () => put('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => put(`<< /Type /Pages /Kids [${kids}] /Count ${n} >>`));
  pages.forEach((p, i) => {
    const id = 3 + i * 3; const [iw, ih] = px[i];
    const draw = `q ${pt(p.w)} 0 0 ${pt(p.h)} ${pt(p.x)} ${pt(p.ph - p.y - p.h)} cm /Im0 Do Q`;
    obj(id, () => put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pt(p.pw)} ${pt(p.ph)}] /Resources << /XObject << /Im0 ${id + 2} 0 R >> >> /Contents ${id + 1} 0 R >>`));
    obj(id + 1, () => put(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`));
    obj(id + 2, () => { put(`<< /Type /XObject /Subtype /Image /Width ${iw} /Height ${ih} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpg.length} >>\nstream\n`); put(p.jpg); put('\nendstream'); });
  });
  const xref = len; const total = 3 + n * 3;
  put(`xref\n0 ${total}\n0000000000 65535 f \n`);
  for (let i = 1; i < total; i++) put(`${String(offs[i]).padStart(10, '0')} 00000 n \n`);
  put(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts as BlobPart[], { type: 'application/pdf' });
}
