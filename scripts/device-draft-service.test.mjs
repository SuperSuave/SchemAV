import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { GlobalFonts, createCanvas } from '@napi-rs/canvas';
import { jsPDF } from 'jspdf';
import {
  draftDeviceFromSpec,
  extractProductDataFromHtml,
  extractReadableTextFromHtml,
  fetchPageContent,
  isBlockedFetchUrl,
  isPrivateOrReservedIp,
  stripBoilerplateHtml,
} from './device-draft-service.mjs';

const PUBLIC_RESOLVER = async () => ['93.184.216.34'];
const require = createRequire(import.meta.url);
const FONT_DIR = path.join(path.dirname(require.resolve('pdfjs-dist/package.json')), 'standard_fonts');
GlobalFonts.registerFromPath(path.join(FONT_DIR, 'LiberationSans-Regular.ttf'), 'SpecTestSans');

function makeSpecPng(lines, { width = 950, height = 300 } = {}) {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#000000';
  ctx.font = '28px SpecTestSans';
  lines.forEach((line, index) => ctx.fillText(line, 28, 50 + index * 48));
  return { png: canvas.toBuffer('image/png'), width, height };
}

test('extractReadableTextFromHtml strips scripts/styles and keeps title + spec text', () => {
  const html = `<!doctype html><html><head><title>AVCorp DSP-X Processor</title>
    <style>.x { color: red; }</style><script>alert('ignore me')</script></head>
    <body><h1>AVCorp DSP-X</h1><p>8x8 audio DSP with 4 Euroblock inputs &amp; 4 outputs.</p>
    <ul><li>1U rack mount</li><li>Power consumption: 45 W</li></ul>
    <!-- hidden comment --><svg><text>svg junk</text></svg></body></html>`;
  const text = extractReadableTextFromHtml(html);
  assert.match(text, /AVCorp DSP-X Processor/);
  assert.match(text, /8x8 audio DSP with 4 Euroblock inputs & 4 outputs/);
  assert.match(text, /Power consumption: 45 W/);
  assert.ok(!text.includes('alert'));
  assert.ok(!text.includes('color: red'));
  assert.ok(!text.includes('svg junk'));
  assert.ok(!text.includes('hidden comment'));
});

test('extractReadableTextFromHtml reads Product JSON-LD first and removes menu boilerplate', () => {
  const html = `<!doctype html><html><head>
    <title>Legrand AV | Select Series PDU with RackLink™, 9 Outlet 20A</title>
    <script type="application/ld+json">{
      "@context": "https://schema.org",
      "@type": "Product",
      "name": "RLNK-920R",
      "brand": { "@type": "Brand", "name": "Middle Atlantic" },
      "mpn": "RLNK-920R",
      "productID": "RLNK-920R",
      "category": "Power",
      "description": "<p>Select Series PDU with RackLink. 20 Amps. 9 Outlets. Individual IP outlet control for 4 outlets. SSH and HTTPS network security.</p>"
    }</script>
  </head><body>
    <div class="header-notification-banner">Holiday Shipping Notice</div>
    <div class="site-wrapper">
      <nav aria-label="Primary"><a href="/vaddio">Vaddio</a><a href="/ise-2027">ISE 2027</a></nav>
      <div class="site-header"><ul class="common-sub-accordion-menu"><li class="product-brand-link"><a href="/cables">DisplayPort</a></li></ul></div>
      <div class="product-detail"><p>9 Outlet 20A PDU with individual outlet control for 4 outlets.</p></div>
      <div class="two-column-menu-item">HDBaseT HDMI</div>
      <footer class="site-footer">Latin America</footer>
    </div>
  </body></html>`;
  const products = extractProductDataFromHtml(html);
  assert.equal(products.length, 1);
  assert.equal(products[0].brand, 'Middle Atlantic');
  assert.equal(products[0].model, 'RLNK-920R');
  assert.equal(products[0].category, 'Power');
  assert.match(products[0].description, /9 Outlets/);

  const text = stripBoilerplateHtml(
    html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>'))
  );
  assert.match(text, /9 Outlet 20A PDU/);
  assert.ok(!/Vaddio|ISE 2027|DisplayPort|HDBaseT|HDMI|Holiday Shipping|Latin America/i.test(text));

  const readable = extractReadableTextFromHtml(html);
  assert.ok(readable.startsWith('Legrand AV | Select Series PDU with RackLink™, 9 Outlet 20A'));
  assert.match(readable, /Brand: Middle Atlantic/);
  assert.match(readable, /Model: RLNK-920R/);
  assert.match(readable, /Category: Power/);
  assert.match(readable, /20 Amps/);
  assert.match(readable, /9 Outlets/);
  assert.ok(!/Vaddio|ISE 2027|DisplayPort|HDBaseT|HDMI|Holiday Shipping|Latin America/i.test(readable));
});

test('extractProductDataFromHtml handles URI @type, nested mainEntity, unquoted type, and ranks the URL match', () => {
  const html = `<html><head><title>PDU Page</title>
    <script type=application/ld+json>{"@type":"WebPage","mainEntity":{"@type":"https://schema.org/Product","name":"PDU-9","brand":{"name":"AVCo"},"mpn":"PDU-9","category":"Power","description":"9 outlets, 20 amps."}}</script>
    <script type="application/ld+json">{"@graph":[{"@type":"Product","name":"Cable Accessory","model":"CBL-1","description":"A long accessory cable description that goes on and on. Cable for many things, with a long description that must not outrank the main product."}]}</script>
  </head><body><main><p>9<span>Outlets</span> and <b>20</b>Amps. Latency < 2 ms.</p></main></body></html>`;
  const products = extractProductDataFromHtml(html, 'https://example.com/products/pdu-9');
  assert.equal(products.length, 2);
  assert.equal(products[0].brand, 'AVCo');
  assert.equal(products[0].model, 'PDU-9');
  assert.equal(products[0].category, 'Power');
  assert.equal(products[1].model, 'CBL-1');

  const readable = extractReadableTextFromHtml(html, 'https://example.com/products/pdu-9');
  assert.match(readable, /Brand: AVCo/);
  assert.match(readable, /Model: PDU-9/);
  assert.match(readable, /Category: Power/);
  assert.ok(!readable.includes('CBL-1'));
  assert.match(readable, /9 Outlets and 20 Amps\. Latency < 2 ms\./);
});

test('stripBoilerplateHtml keeps inline word breaks, literal < signs, and recovers from unclosed boilerplate', () => {
  const inline = stripBoilerplateHtml('<p>9<span>Outlets</span> and <b>20</b>Amps. Latency < 2 ms.</p>');
  assert.equal(inline, '9 Outlets and 20 Amps. Latency < 2 ms.');

  const unclosed = stripBoilerplateHtml(
    '<div class="menu">broken nav <div>Product: PDU-9 with 9 outlets and 20 amps'
  );
  assert.match(unclosed, /Product: PDU-9 with 9 outlets and 20 amps/);
});

test('isBlockedFetchUrl blocks local/private targets and allows public URLs', () => {
  assert.equal(isBlockedFetchUrl('http://localhost:3000/spec'), true);
  assert.equal(isBlockedFetchUrl('http://127.0.0.1/admin'), true);
  assert.equal(isBlockedFetchUrl('http://192.168.1.10/spec'), true);
  assert.equal(isBlockedFetchUrl('http://10.0.0.5/'), true);
  assert.equal(isBlockedFetchUrl('http://172.16.0.4/'), true);
  assert.equal(isBlockedFetchUrl('http://172.31.255.1/'), true);
  assert.equal(isBlockedFetchUrl('http://169.254.169.254/latest/meta-data'), true);
  assert.equal(isBlockedFetchUrl('http://printer.local/spec'), true);
  assert.equal(isBlockedFetchUrl('file:///etc/passwd'), true);
  assert.equal(isBlockedFetchUrl('ftp://example.com/spec.pdf'), true);
  assert.equal(isBlockedFetchUrl('https://www.example.com/product/dsp-x'), false);
  assert.equal(isBlockedFetchUrl('http://172.32.0.1/'), false);
});

test('fetchPageContent reads HTML pages and respects PDF content type via injected fetch', async () => {
  const fetchImpl = async (url, init) => {
    assert.ok(init.headers['User-Agent']);
    if (url.endsWith('.pdf')) {
      return {
        ok: true,
        headers: new Headers({ 'content-type': 'application/pdf' }),
        arrayBuffer: async () => new Uint8Array([37, 80, 68, 70]).buffer,
      };
    }
    return {
      ok: true,
      headers: new Headers({ 'content-type': 'text/html; charset=utf-8' }),
      text: async () => '<html><head><title>DSP-X</title></head><body><p>4 HDMI inputs and 2 HDMI outputs. 1U rack.</p></body></html>',
    };
  };
  const page = await fetchPageContent('https://example.com/dsp-x', fetchImpl, { resolveHost: PUBLIC_RESOLVER });
  assert.equal(page.media, null);
  assert.match(page.text, /4 HDMI inputs and 2 HDMI outputs/);

  const pdf = await fetchPageContent('https://example.com/spec.pdf', fetchImpl, { resolveHost: PUBLIC_RESOLVER });
  assert.equal(pdf.media?.mimeType, 'application/pdf');
  assert.ok(pdf.media?.dataBase64.length > 0);

  await assert.rejects(
    () => fetchPageContent('http://127.0.0.1/secret', fetchImpl, { resolveHost: PUBLIC_RESOLVER }),
    /private network|public/i
  );
  await assert.rejects(
    () =>
      fetchPageContent(
        'https://example.com/missing',
        async () => ({
          ok: false,
          status: 404,
          headers: new Headers(),
        }),
        { resolveHost: PUBLIC_RESOLVER }
      ),
    /HTTP 404/
  );
});

test('isPrivateOrReservedIp covers IPv4, IPv6, loopback, link-local, and documentation ranges', () => {
  for (const ip of [
    '127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.0.1', '169.254.169.254', '100.64.0.1',
    '198.18.0.1', '203.0.113.5', '224.0.0.1', '0.0.0.0', '::1', '::', 'fe80::1', 'fc00::1',
    'fd12:3456::1', 'ff02::1', '2001:db8::1', '::ffff:127.0.0.1',
  ]) {
    assert.equal(isPrivateOrReservedIp(ip), true, `${ip} should be blocked`);
  }
  for (const ip of ['8.8.8.8', '93.184.216.34', '1.1.1.1', '2606:4700:4700::1111']) {
    assert.equal(isPrivateOrReservedIp(ip), false, `${ip} should be public`);
  }
});

test('fetchPageContent rejects hostnames that resolve privately and public-to-private redirects', async () => {
  let fetched = 0;
  const publicFetch = async () => {
    fetched += 1;
    return {
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'text/html' }),
      text: async () => '<html><body><p>4 HDMI inputs and 2 HDMI outputs for a public page test.</p></body></html>',
    };
  };
  // lvh.me resolves to 127.0.0.1 in real DNS; inject that resolver to verify the DNS check.
  await assert.rejects(
    () =>
      fetchPageContent('http://lvh.me:8080/admin', publicFetch, {
        resolveHost: async () => ['127.0.0.1'],
      }),
    /private network|public/i
  );
  assert.equal(fetched, 0);

  const redirectFetch = async (url) => {
    fetched += 1;
    if (url === 'https://example.com/start') {
      return {
        ok: false,
        status: 302,
        headers: new Headers({ location: 'http://127.0.0.1/admin' }),
        text: async () => '',
      };
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };
  await assert.rejects(
    () => fetchPageContent('https://example.com/start', redirectFetch, { resolveHost: PUBLIC_RESOLVER }),
    /private network|public/i
  );
  assert.equal(fetched, 1);

  const publicRedirectFetch = async (url) => {
    if (url === 'https://example.com/start') {
      return {
        ok: false,
        status: 301,
        headers: new Headers({ location: '/final' }),
        text: async () => '',
      };
    }
    assert.equal(url, 'https://example.com/final');
    return {
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'text/html' }),
      text: async () => '<html><body><p>Final public product page with enough readable specification text.</p></body></html>',
    };
  };
  const final = await fetchPageContent('https://example.com/start', publicRedirectFetch, {
    resolveHost: PUBLIC_RESOLVER,
  });
  assert.match(final.text, /Final public product page/);
});

test('draftDeviceFromSpec validates input and falls back without an API key', async () => {
  const empty = await draftDeviceFromSpec({});
  assert.equal(empty.ok, false);
  assert.equal(empty.status, 400);

  const localDefault = await draftDeviceFromSpec(
    { text: 'AVCorp DSP-X 8x8 DSP. 4 HDMI inputs. 2U rack mount.' },
    { apiKey: '' }
  );
  assert.equal(localDefault.ok, true);
  assert.equal(localDefault.aiUsed, false);
  assert.equal(localDefault.draft, null);
  assert.equal(localDefault.warning, undefined);
  assert.match(localDefault.sourceText, /AVCorp DSP-X/);

  const noKey = await draftDeviceFromSpec(
    { text: 'AVCorp DSP-X 8x8 DSP. 4 HDMI inputs. 2U rack mount.', useAi: true },
    { apiKey: '' }
  );
  assert.equal(noKey.ok, true);
  assert.equal(noKey.aiUsed, false);
  assert.equal(noKey.draft, null);
  assert.match(noKey.sourceText, /AVCorp DSP-X/);
  assert.match(noKey.warning || '', /GEMINI_API_KEY/i);

  const badMime = await draftDeviceFromSpec(
    { dataBase64: 'AAAA', mimeType: 'application/zip', fileName: 'spec.zip' },
    { apiKey: '' }
  );
  assert.equal(badMime.ok, false);
  assert.equal(badMime.status, 400);

  const privateHost = await draftDeviceFromSpec(
    { url: 'http://lvh.me/admin' },
    { apiKey: '', resolveHost: async () => ['127.0.0.1'] }
  );
  assert.equal(privateHost.ok, false);
  assert.equal(privateHost.status, 422);
  assert.match(privateHost.error, /private network|public/i);

  const noContent = await draftDeviceFromSpec(
    {
      url: 'https://example.com/empty',
    },
    {
      apiKey: '',
      resolveHost: PUBLIC_RESOLVER,
      fetchImpl: async () => ({
        ok: true,
        headers: new Headers({ 'content-type': 'text/html' }),
        text: async () => '<html><body><script>nothing</script></body></html>',
      }),
    }
  );
  assert.equal(noContent.ok, false);
  assert.equal(noContent.status, 422);
});

test('draftDeviceFromSpec keeps local mode by default and never calls Gemini without useAi', async () => {
  let geminiFetches = 0;
  const localText = await draftDeviceFromSpec(
    { text: 'AVCorp DSP-X 8x8 DSP. 4 HDMI inputs. 2U rack mount.' },
    {
      apiKey: 'test-key-present',
      fetchImpl: async () => {
        geminiFetches += 1;
        throw new Error('No fetch expected for pasted text');
      },
    }
  );
  assert.equal(localText.ok, true);
  assert.equal(localText.aiUsed, false);
  assert.equal(localText.draft, null);
  assert.equal(localText.warning, undefined);
  assert.equal(geminiFetches, 0);

  const localPage = await draftDeviceFromSpec(
    { url: 'https://example.com/pdu', useAi: false },
    {
      apiKey: 'test-key-present',
      resolveHost: PUBLIC_RESOLVER,
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'text/html' }),
        text: async () =>
          '<html><head><title>PDU-9</title></head><body><main><p>9 Outlets, 20 Amps PDU with network control.</p></main></body></html>',
      }),
    }
  );
  assert.equal(localPage.ok, true);
  assert.equal(localPage.aiUsed, false);
  assert.equal(localPage.draft, null);
  assert.equal(localPage.warning, undefined);
  assert.match(localPage.sourceText, /PDU-9/);
  assert.match(localPage.sourceText, /9 Outlets/);

  const localMedia = await draftDeviceFromSpec(
    { fileName: 'spec.pdf', mimeType: 'application/pdf', dataBase64: 'JVBERg==' },
    { apiKey: 'test-key-present' }
  );
  assert.equal(localMedia.ok, false);
  assert.equal(localMedia.status, 422);
  assert.match(localMedia.error, /not a valid PDF/i);
});

function makeSpecPdf(lines, options = {}) {
  const doc = new jsPDF();
  for (const line of lines) {
    doc.setFontSize(line.size || 11);
    if (Array.isArray(line.text)) {
      doc.text(line.text[0], line.x ?? 20, line.y);
      doc.text(line.text[1], 105, line.y);
    } else {
      doc.text(line.text, line.x ?? 20, line.y);
    }
  }
  if (options.blank) doc.addPage();
  return Buffer.from(doc.output('arraybuffer'));
}

test('draftDeviceFromSpec extracts PDF text locally, including table columns, without an API key', async () => {
  const pdf = makeSpecPdf([
    { text: 'AVCorp DSP-X Audio Processor', y: 20, size: 16 },
    { text: 'Model: DSP-X', y: 30 },
    { text: '1U rack processor with 8 mic/line inputs and 8 outputs.', y: 40 },
    { text: ['Inputs:', '4 HDMI'], y: 52 },
    { text: ['Outputs:', '2 HDMI'], y: 62 },
    { text: 'Power consumption: 45 W', y: 72 },
  ]);
  const result = await draftDeviceFromSpec(
    { fileName: 'dsp-x.pdf', mimeType: 'application/pdf', dataBase64: pdf.toString('base64'), useAi: false },
    { apiKey: '' }
  );
  assert.equal(result.ok, true);
  assert.equal(result.aiUsed, false);
  assert.equal(result.draft, null);
  assert.match(result.sourceText, /AVCorp DSP-X Audio Processor/);
  assert.match(result.sourceText, /Inputs: \| 4 HDMI/);
  assert.match(result.sourceText, /Outputs: \| 2 HDMI/);
  assert.match(result.sourceText, /Power consumption: 45 W/);

  const noKeyAi = await draftDeviceFromSpec(
    { dataBase64: pdf.toString('base64'), fileName: 'dsp-x.pdf', mimeType: 'application/pdf', useAi: true },
    { apiKey: '' }
  );
  assert.equal(noKeyAi.ok, true);
  assert.equal(noKeyAi.aiUsed, false);
  assert.match(noKeyAi.sourceText, /Model: DSP-X/);
  assert.match(noKeyAi.warning || '', /GEMINI_API_KEY/i);
});

test('draftDeviceFromSpec extracts linked PDF text locally from a URL', async () => {
  const pdf = makeSpecPdf([
    { text: 'AVCorp Video Switcher VS-4', y: 20, size: 16 },
    { text: 'Model: VS-4', y: 30 },
    { text: '4 HDMI inputs and 2 HDMI outputs.', y: 40 },
  ]);
  const fetchImpl = async () => ({
    ok: true,
    status: 200,
    headers: new Headers({ 'content-type': 'application/pdf' }),
    arrayBuffer: async () => pdf.buffer.slice(pdf.byteOffset, pdf.byteOffset + pdf.byteLength),
  });
  const result = await draftDeviceFromSpec(
    { url: 'https://example.com/spec.pdf', useAi: false },
    { apiKey: '', resolveHost: PUBLIC_RESOLVER, fetchImpl }
  );
  assert.equal(result.ok, true);
  assert.equal(result.aiUsed, false);
  assert.match(result.sourceText, /AVCorp Video Switcher VS-4/);
  assert.match(result.sourceText, /4 HDMI inputs and 2 HDMI outputs/);
});

test('draftDeviceFromSpec reports blank PDFs and bad images clearly in local mode', async () => {
  const scannedPdf = makeSpecPdf([], { blank: true });
  const pdfResult = await draftDeviceFromSpec(
    { fileName: 'scan.pdf', mimeType: 'application/pdf', dataBase64: scannedPdf.toString('base64'), useAi: false },
    { apiKey: '' }
  );
  assert.equal(pdfResult.ok, false);
  assert.equal(pdfResult.status, 422);
  assert.match(pdfResult.error, /no selectable text.*OCR/i);

  const blankImage = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const imageResult = await draftDeviceFromSpec(
    { fileName: 'bad.png', mimeType: 'image/png', dataBase64: blankImage.toString('base64'), useAi: false },
    { apiKey: '' }
  );
  assert.equal(imageResult.ok, false);
  assert.equal(imageResult.status, 422);
  assert.match(imageResult.error, /image|OCR|readable/i);
});

test('draftDeviceFromSpec reads text from an uploaded image with local OCR', async () => {
  const { png } = makeSpecPng([
    'AVCorp DSP-X Audio Processor',
    'Model: DSP-X',
    '12 mic line inputs and 8 line outputs',
    'Power consumption: 45 W',
  ]);
  const result = await draftDeviceFromSpec(
    {
      fileName: 'dsp-x.png',
      mimeType: 'image/png',
      dataBase64: png.toString('base64'),
      useAi: false,
    },
    { apiKey: '' }
  );
  assert.equal(result.ok, true, result.error);
  assert.equal(result.aiUsed, false);
  assert.equal(result.draft, null);
  assert.match(result.sourceText, /AVCorp DSP-X Audio Processor/);
  assert.match(result.sourceText, /12 mic line inputs and 8 line outputs/);
  assert.match(result.sourceText, /Power consumption: 45 W/);

  const tooLarge = createCanvas(6000, 5000).toBuffer('image/png');
  const largeResult = await draftDeviceFromSpec(
    { fileName: 'huge.png', mimeType: 'image/png', dataBase64: tooLarge.toString('base64'), useAi: false },
    { apiKey: '' }
  );
  assert.equal(largeResult.ok, false);
  assert.equal(largeResult.status, 422);
  assert.match(largeResult.error, /too large for local OCR/i);
});

test('draftDeviceFromSpec renders and OCRs image-only scanned PDFs locally', async () => {
  const { png, width, height } = makeSpecPng([
    'AVCorp DSP-X Audio Processor',
    'Model: DSP-X',
    '12 mic line inputs and 8 line outputs',
    'Power consumption: 45 W',
  ]);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: [width, height] });
  doc.addImage(png, 'PNG', 0, 0, width, height);
  const scannedPdf = Buffer.from(doc.output('arraybuffer'));
  const result = await draftDeviceFromSpec(
    { fileName: 'scan.pdf', mimeType: 'application/pdf', dataBase64: scannedPdf.toString('base64'), useAi: false },
    { apiKey: '' }
  );
  assert.equal(result.ok, true, result.error);
  assert.equal(result.aiUsed, false);
  assert.match(result.sourceText, /AVCorp DSP-X Audio Processor/);
  assert.match(result.sourceText, /12 mic line inputs and 8 line outputs/);
});

test('draftDeviceFromSpec uses injected AI client failure as warning fallback', async () => {
  // Without a real key/network, an invalid key should yield a non-fatal warning and source text.
  const originalFetch = globalThis.fetch;
  let called = false;
  const result = await draftDeviceFromSpec(
    { text: 'AVCorp DSP-X with 4 HDMI inputs and 2 HDMI outputs. 1U.', useAi: true },
    {
      apiKey: 'test-invalid-key',
      model: 'gemini-2.5-flash',
      fetchImpl: async () => {
        called = true;
        return {
          ok: true,
          headers: new Headers({ 'content-type': 'text/html' }),
          text: async () => '<p>unused</p>',
        };
      },
    }
  );
  globalThis.fetch = originalFetch;
  assert.equal(result.ok, true);
  if (result.aiUsed) {
    assert.ok(result.draft && typeof result.draft === 'object');
  } else {
    assert.equal(result.draft, null);
    assert.match(result.warning || '', /AI drafting failed/i);
    assert.match(result.sourceText, /AVCorp DSP-X/);
  }
  assert.equal(called, false);
});

test('fetchPageContent rejects bot-challenge pages with a paste-text hint', async () => {
  const botFetch = async () => ({
    ok: true,
    status: 200,
    headers: new Headers({ 'content-type': 'text/html; charset=utf-8' }),
    text: async () =>
      '<html><head><title>Request Rejected</title></head><body><h1>Request Rejected</h1><p>The requested URL was rejected. Bot Defense.</p></body></html>',
  });
  await assert.rejects(
    () =>
      fetchPageContent('https://www.extron.com/product/in1608xi', botFetch, {
        resolveHost: PUBLIC_RESOLVER,
      }),
    /bot-protection challenge.*paste the spec text/i
  );

  const draftResult = await draftDeviceFromSpec(
    { url: 'https://www.extron.com/product/in1608xi' },
    { apiKey: '', resolveHost: PUBLIC_RESOLVER, fetchImpl: botFetch }
  );
  assert.equal(draftResult.ok, false);
  assert.equal(draftResult.status, 422);
  assert.match(draftResult.error, /bot-protection challenge/i);
});

test('fetchPageContent explains HTTP 403 retailer refusals and short JavaScript shells', async () => {
  const refusedFetch = async () => ({
    ok: false,
    status: 403,
    headers: new Headers({ 'content-type': 'text/html; charset=utf-8' }),
    text: async () => '<html><head><title>Access to this page has been denied</title></head><body>Access Denied</body></html>',
  });
  await assert.rejects(
    () =>
      fetchPageContent('https://www.sweetwater.com/store/detail/K10.2--qsc-k10-2', refusedFetch, {
        resolveHost: PUBLIC_RESOLVER,
      }),
    /refused the request \(HTTP 403\).*paste the spec text/i
  );
  const refusedDraft = await draftDeviceFromSpec(
    { url: 'https://www.sweetwater.com/store/detail/K10.2--qsc-k10-2' },
    { apiKey: '', resolveHost: PUBLIC_RESOLVER, fetchImpl: refusedFetch }
  );
  assert.equal(refusedDraft.ok, false);
  assert.equal(refusedDraft.status, 422);
  assert.match(refusedDraft.error, /refused the request \(HTTP 403\).*paste the spec text/i);

  const shellFetch = async () => ({
    ok: true,
    status: 200,
    headers: new Headers({ 'content-type': 'text/html; charset=utf-8' }),
    text: async () =>
      '<html><head><title>Home: Hall Research</title></head><body><div id="root"></div><script src="/app.js"></script></body></html>',
  });
  await assert.rejects(
    () =>
      fetchPageContent('https://atlona.com/product/ome-ms42', shellFetch, {
        resolveHost: PUBLIC_RESOLVER,
      }),
    /did not contain enough readable text.*paste the spec text/i
  );
  const shellDraft = await draftDeviceFromSpec(
    { url: 'https://atlona.com/product/ome-ms42' },
    { apiKey: '', resolveHost: PUBLIC_RESOLVER, fetchImpl: shellFetch }
  );
  assert.equal(shellDraft.ok, false);
  assert.equal(shellDraft.status, 422);
  assert.match(shellDraft.error, /did not contain enough readable text.*paste the spec text/i);
});
