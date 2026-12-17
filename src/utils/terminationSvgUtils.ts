import { TERMINATION_DETAIL_SVGS } from '../data/terminationDetailSvgs';

export interface PrepareTerminationSvgOptions {
  detailId: string;
  cableIdTag?: string;
  theme?: 'dark' | 'blueprint';
  showTitleBanner?: boolean;
}

/**
 * Escapes text safely for XML/SVG element content.
 */
export function escapeXmlText(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Namespaces all <defs> element IDs (markers, patterns, reusable symbols) and
 * updates all url(#...) / href="#..." references so multiple termination SVGs
 * rendered simultaneously in the DOM never collide.
 */
export function namespaceSvgIds(svg: string, prefix: string): string {
  const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '_');
  const defsMatch = svg.match(/<defs>[\s\S]*?<\/defs>/);
  if (!defsMatch) return svg;

  const ids = new Set<string>();
  const idRegex = /\bid="([^"]+)"/g;
  let m: RegExpExecArray | null;
  while ((m = idRegex.exec(defsMatch[0])) !== null) {
    ids.add(m[1]);
  }
  if (ids.size === 0) return svg;

  let result = svg;
  for (const id of ids) {
    const escapedId = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const namespaced = `${safePrefix}-${id}`;
    result = result
      .replace(new RegExp(`\\bid="${escapedId}"`, 'g'), `id="${namespaced}"`)
      .replace(new RegExp(`url\\(#${escapedId}\\)`, 'g'), `url(#${namespaced})`)
      .replace(new RegExp(`\\bhref="#${escapedId}"`, 'g'), `href="#${namespaced}"`)
      .replace(new RegExp(`\\bxlink:href="#${escapedId}"`, 'g'), `xlink:href="#${namespaced}"`);
  }
  return result;
}

/**
 * Substitutes the placeholder `CABLE #` wrap-label text with a live cable tag,
 * automatically scaling down font size for longer tags so text stays inside the wrap.
 */
export function applyCableTagToSvg(svg: string, cableIdTag?: string): string {
  const trimmed = cableIdTag?.trim();
  if (!trimmed || trimmed === 'CABLE #') return svg;

  const display = trimmed.length > 18 ? `${trimmed.slice(0, 17)}…` : trimmed;
  const escaped = escapeXmlText(display);

  return svg.replace(
    /(<text\b[^>]*font-size=")(\d+(?:\.\d+)?)("[^>]*>)CABLE #(<\/text>)/g,
    (_full, before, sizeStr, mid, after) => {
      const baseSize = parseFloat(sizeStr);
      let adjusted = baseSize;
      if (display.length > 14) {
        adjusted = Math.max(10, Math.round((baseSize - 4.5) * 10) / 10);
      } else if (display.length > 10) {
        adjusted = Math.max(11.5, Math.round((baseSize - 2.5) * 10) / 10);
      }
      return `${before}${adjusted}${mid}${escaped}${after}`;
    }
  );
}

/**
 * Maps the crisp white-paper CAD palette to a high-contrast Dark Rack palette
 * while preserving all real wire insulation and heat-shrink collar colors.
 */
export function applySvgTheme(svg: string, theme: 'dark' | 'blueprint'): string {
  if (theme === 'blueprint') return svg;

  let result = svg;

  // 1. Outer sheet background rectangle -> deep slate canvas with subtle frame
  result = result.replace(
    /<rect x="2" y="2" width="876" height="496" fill="#fff" stroke="#000" stroke-width="1\.5" \/>/,
    '<rect x="2" y="2" width="876" height="496" fill="#0b1120" stroke="#334155" stroke-width="1.5" />'
  );

  // 2. Replace black outer casing on black wire conductors so black wires stay legible on dark
  //    (Outer stroke="#000" width="8" + inner stroke="#222" width="6" -> light casing + dark charcoal core)
  result = result.replace(
    /stroke="#000" stroke-width="8"/g,
    'stroke="#94a3b8" stroke-width="8"'
  );
  result = result.replace(
    /stroke="#222" stroke-width="6"/g,
    'stroke="#1e293b" stroke-width="6"'
  );

  // 3. White conductor insulation (eBUS -S) stays crisp white on dark (protect before general #fff swap)
  result = result.replace(
    /stroke="#fff" stroke-width="6"/g,
    'stroke="__KEEP_WHITE_WIRE__" stroke-width="6"'
  );

  // 4. White dashed collar boundary line stays crisp white on colored heat shrink
  result = result.replace(
    /stroke="#fff" stroke-width="1\.2" stroke-dasharray="4,3"/g,
    'stroke="__KEEP_WHITE_DASH__" stroke-width="1.2" stroke-dasharray="4,3"'
  );

  // 5. Stripe patterns background stays white so T568B white-striped conductors remain accurate
  result = result.replace(
    /(<pattern\b[\s\S]*?<\/pattern>)/g,
    (pat) => pat.replace(/fill="#fff"/g, 'fill="__KEEP_PATTERN_WHITE__"')
  );

  // 6. Black 3:1 heat shrink strain relief on RJ45 stays dark slate with visible border
  result = result.replace(
    /fill="#222" stroke="#000"/g,
    'fill="#0f172a" stroke="#94a3b8"'
  );

  // 7. Guide bar fill="#000" on RJ45 -> slate-400 so it stands out on dark
  result = result.replace(
    /<rect x="453" y="88" width="18" height="54" fill="#000" \/>/g,
    '<rect x="453" y="88" width="18" height="54" fill="#94a3b8" />'
  );

  // 8. Muted gray N/C labels become lighter slate on dark
  result = result
    .replace(/fill="#666"/g, 'fill="#94a3b8"')
    .replace(/fill="#555"/g, 'fill="#94a3b8"');

  // 9. Swap remaining CAD paper white fills -> dark slate surfaces, and black ink -> crisp off-white
  result = result
    .replace(/fill="#fff"/g, 'fill="#141e33"')
    .replace(/fill="#000"/g, 'fill="#e2e8f0"')
    .replace(/stroke="#000"/g, 'stroke="#cbd5e1"')
    .replace(/stroke="#666"/g, 'stroke="#94a3b8"')
    .replace(/stroke="#e6f4ff"/g, 'stroke="#38bdf8"');

  // 10. Restore protected white wire, collar dash, and T568B stripe pattern whites
  result = result
    .replace(/__KEEP_WHITE_WIRE__/g, '#f8fafc')
    .replace(/__KEEP_WHITE_DASH__/g, '#ffffff')
    .replace(/__KEEP_PATTERN_WHITE__/g, '#ffffff');

  return result;
}

/**
 * Returns the raw curated SVG markup for a given detail ID, if available.
 */
export function getRawTerminationSvg(detailId: string): string | undefined {
  return TERMINATION_DETAIL_SVGS[detailId];
}

/**
 * Prepares a curated CAD termination SVG for live DOM rendering or PDF export:
 * - Namespaces `<defs>` IDs so multiple SVGs never collide
 * - Replaces `CABLE #` with the active cable tag if provided
 * - Optionally hides the bottom `#footer-title` banner
 * - Applies CAD Blueprint (light) or Dark Rack theme
 * - Ensures responsive width/height (`100%` / `auto`) for fluid container scaling
 */
export function prepareTerminationSvg(
  rawSvg: string,
  options: PrepareTerminationSvgOptions
): string {
  const {
    detailId,
    cableIdTag,
    theme = 'blueprint',
    showTitleBanner = true,
  } = options;

  let svg = namespaceSvgIds(rawSvg, `td-${detailId}`);
  svg = applyCableTagToSvg(svg, cableIdTag);

  if (!showTitleBanner) {
    svg = svg.replace(/<g id="footer-title"[\s\S]*?<\/g>/, '');
  }

  svg = applySvgTheme(svg, theme);

  // Make root <svg> responsive inside React containers while keeping exact 880×500 viewBox
  svg = svg.replace(
    /<svg\b([^>]*)\bwidth="880"\s+height="500"/,
    '<svg$1 width="100%" style="display:block;width:100%;height:auto;"'
  );

  return svg;
}

/**
 * Extracts the standalone Blueprint SVG string (with explicit 880×500 pixel dimensions)
 * ready to be loaded into an `Image` and rasterized onto an offscreen `<canvas>` for PDF export.
 */
export function prepareTerminationSvgForPdf(
  detailId: string,
  cableIdTag?: string
): string | undefined {
  const raw = TERMINATION_DETAIL_SVGS[detailId];
  if (!raw) return undefined;
  let svg = namespaceSvgIds(raw, `pdf-${detailId}`);
  svg = applyCableTagToSvg(svg, cableIdTag);
  return svg;
}
