import test from 'node:test';
import assert from 'node:assert/strict';
import { TERMINATION_DETAILS } from '../data/terminationDetails';
import { TERMINATION_DETAIL_SVGS } from '../data/terminationDetailSvgs';
import {
  applyCableTagToSvg,
  applySvgTheme,
  namespaceSvgIds,
  prepareTerminationSvg,
  prepareTerminationSvgForPdf,
} from './terminationSvgUtils';

test('every detail in TERMINATION_DETAILS has a curated 880x500 SVG with uniform y=435 footer', () => {
  assert.equal(TERMINATION_DETAILS.length, 33);
  assert.equal(Object.keys(TERMINATION_DETAIL_SVGS).length, 33);

  for (const detail of TERMINATION_DETAILS) {
    const svg = TERMINATION_DETAIL_SVGS[detail.id];
    assert.ok(svg, `Missing curated SVG for detail ${detail.id}`);
    assert.ok(svg.includes('viewBox="0 0 880 500"'), `Unexpected viewBox in ${detail.id}`);
    assert.ok(
      svg.includes('transform="translate(145, 435)"'),
      `Footer not anchored at y=435 in ${detail.id}`
    );
    assert.ok(!svg.includes('PHEONIX'), `Typo PHEONIX found in ${detail.id}`);
    assert.ok(!svg.includes('PHOENIX'), `Legacy PHOENIX title found in ${detail.id}`);
    assert.ok(!svg.includes('¼'), `Unicode ¼ fraction found in ${detail.id}`);
    assert.ok(!svg.includes('1/8"'), `Legacy 1/8" overhang found in ${detail.id}`);
  }
});

test('all audio details (101–120) use blue heat shrink collars and blue metadata', () => {
  const audioIds = TERMINATION_DETAILS.filter((d) => Number(d.id) >= 101 && Number(d.id) <= 120);
  assert.equal(audioIds.length, 20);
  for (const d of audioIds) {
    assert.equal(d.collarColor, 'blue', `Expected blue collarColor on ${d.id}`);
    const svg = TERMINATION_DETAIL_SVGS[d.id];
    assert.ok(svg.includes('BLUE HEAT SHRINK'), `Expected BLUE HEAT SHRINK text in ${d.id}`);
    assert.ok(svg.includes('#1d6fe2'), `Expected blue collar hex #1d6fe2 in ${d.id}`);
  }
});

test('RJ45 568B bottom-view pinout order and spacing are fixed on 129 and 131', () => {
  for (const id of ['129', '131']) {
    const svg = TERMINATION_DETAIL_SVGS[id];
    assert.ok(svg.includes('>8. BROWN<'), `Expected 8. BROWN in ${id}`);
    assert.ok(svg.includes('>2. ORANGE<'), `Expected 2. ORANGE in ${id}`);
    assert.ok(svg.includes('>1. ORANGE/WHITE<'), `Expected 1. ORANGE/WHITE in ${id}`);
    assert.ok(!svg.includes('7.ORANGE'), `Missing-space typo still in ${id}`);
  }
  assert.ok(
    TERMINATION_DETAIL_SVGS['131'].includes('points="465,86 485,74 604,74"'),
    'Expected fixed GUIDE BAR leader on 131'
  );
});

test('specific engineering fixes: 103 N/C + R/L, 114 loose shield, 117 stray 3/16 removed, 127 aligned labels, 128 5th pole N/C', () => {
  // 103
  assert.ok(TERMINATION_DETAIL_SVGS['103'].includes('>N/C<'));
  assert.ok(TERMINATION_DETAIL_SVGS['103'].includes('id="channel-labels"'));
  assert.ok(TERMINATION_DETAIL_SVGS['103'].includes('<text x="108" y="298">L</text>'));

  // 104, 109, 110, 111 L-label vertical centering
  for (const id of ['104', '109', '110', '111']) {
    assert.ok(
      TERMINATION_DETAIL_SVGS[id].includes('<text x="108" y="298">L</text>'),
      `Expected centered L label on ${id}`
    );
  }

  // 114 loose shield inside connector
  assert.ok(TERMINATION_DETAIL_SVGS['114'].includes('LEAVE LOOSE IN CONNECTOR'));

  // 117 stray 3/16" removed
  assert.ok(!TERMINATION_DETAIL_SVGS['117'].includes('x1="726"'));

  // 127 wire labels aligned to conductors (152, 202, 252)
  assert.ok(TERMINATION_DETAIL_SVGS['127'].includes('y="202">TX (PIN 3) BLACK'));
  assert.ok(TERMINATION_DETAIL_SVGS['127'].includes('y="252">GND (PIN 5) SHIELD'));

  // 128 5th pole N/C + (+SIGNAL) typo fix
  assert.ok(TERMINATION_DETAIL_SVGS['128'].includes('N/C (UNUSED'));
  assert.ok(TERMINATION_DETAIL_SVGS['128'].includes('(+SIGNAL) +S'));
  assert.ok(!TERMINATION_DETAIL_SVGS['128'].includes('(+ SIGNAL)'));

  // 121–126 all include consistent 3/16" strip callout
  for (const id of ['121', '122A', '122B', '123', '124', '125', '126']) {
    assert.ok(
      TERMINATION_DETAIL_SVGS[id].includes('>3/16"<'),
      `Expected 3/16" strip callout on ${id}`
    );
  }
});

test('namespaceSvgIds prevents cross-SVG <defs> ID collisions across all 33 details', () => {
  const seenIds = new Set<string>();
  for (const detail of TERMINATION_DETAILS) {
    const prepared = prepareTerminationSvg(TERMINATION_DETAIL_SVGS[detail.id], {
      detailId: detail.id,
      theme: 'blueprint',
    });
    const defsMatch = prepared.match(/<defs>[\s\S]*?<\/defs>/);
    assert.ok(defsMatch, `Expected <defs> in ${detail.id}`);
    for (const m of defsMatch[0].matchAll(/\bid="([^"]+)"/g)) {
      const id = m[1];
      assert.ok(!seenIds.has(id), `Duplicate <defs> ID ${id} across SVGs`);
      seenIds.add(id);
    }
    assert.ok(
      !prepared.includes('url(#arrow-start)'),
      `Un-namespaced url(#arrow-start) left in ${detail.id}`
    );
  }
});

test('applyCableTagToSvg substitutes CABLE # safely and escapes XML special chars', () => {
  const raw = TERMINATION_DETAIL_SVGS['108'];
  const tagged = applyCableTagToSvg(raw, 'AUD-101 & <R>');
  assert.ok(!tagged.includes('>CABLE #<'));
  assert.ok(tagged.includes('AUD-101 &amp; &lt;R&gt;'));
  // Long tags scale down font-size cleanly
  const longTagged = applyCableTagToSvg(raw, 'AUD-CONFERENCE-014');
  assert.ok(longTagged.includes('font-size="11.5"'));
});

test('applySvgTheme preserves real wire/collar colors in Dark mode while inverting paper/ink', () => {
  const dark108 = applySvgTheme(TERMINATION_DETAIL_SVGS['108'], 'dark');
  assert.ok(dark108.includes('fill="#0b1120"'));
  assert.ok(dark108.includes('fill="#1d6fe2"'), 'Blue collar color must be preserved');
  assert.ok(dark108.includes('stroke="#d62828"'), 'Red conductor color must be preserved');
  assert.ok(dark108.includes('fill="#e2e8f0"'), 'Text ink must adapt to light slate');

  const dark131 = applySvgTheme(TERMINATION_DETAIL_SVGS['131'], 'dark');
  assert.ok(dark131.includes('fill="#ffffff"'), 'T568B stripe pattern white background preserved');
});

test('prepareTerminationSvgForPdf keeps explicit 880x500 dimensions and namespaces defs', () => {
  const pdfSvg = prepareTerminationSvgForPdf('123', 'REL-01');
  assert.ok(pdfSvg);
  assert.ok(pdfSvg.includes('width="880" height="500"'));
  assert.ok(pdfSvg.includes('id="pdf-123-arrow-start"'));
  assert.ok(pdfSvg.includes('>REL-01<'));
});

test('speaker 1/4" bare strip, XLR 1/4"–1/2" exposed collar, jacket strips, and no-visible-copper notes are present', () => {
  // 5.08mm speaker blocks 101 & 102 use 1/4" bare strip
  for (const id of ['101', '102']) {
    const svg = TERMINATION_DETAIL_SVGS[id];
    assert.ok(svg.includes('>1/4"<'), `Expected 1/4" bare callout on speaker detail ${id}`);
    assert.ok(svg.includes('NO BARE COPPER VISIBLE'), `Expected no-copper note on ${id}`);
  }

  // XLR 117–120 show 1/4"–1/2" exposed past housing on assembled view + jacket strip note
  for (const id of ['117', '118', '119', '120']) {
    const svg = TERMINATION_DETAIL_SVGS[id];
    assert.ok(svg.includes('1/4&quot;–1/2&quot; EXPOSED PAST HOUSING'), `Expected exposed-past-housing callout on XLR ${id}`);
    assert.ok(svg.includes('OUTER JACKET STRIP 5/8&quot;–3/4&quot;'), `Expected jacket strip note on XLR ${id}`);
    assert.ok(svg.includes('NO BARE COPPER VISIBLE'), `Expected no-copper note on XLR ${id}`);
  }

  // TRS/TS/RCA 112–116 & captive screw 103–111, 121–128 include no-visible-copper notes
  for (const id of ['103', '112', '113', '114', '115', '116', '121', '127', '128']) {
    assert.ok(
      TERMINATION_DETAIL_SVGS[id].includes('NO BARE COPPER VISIBLE'),
      `Expected no-copper workmanship note on ${id}`
    );
  }
});
