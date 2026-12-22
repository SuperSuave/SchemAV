import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {
  SPEC_CAPTURE_KEY,
  SPEC_CAPTURE_MAX_TEXT,
  assembleBrowserCaptureBookmarklet,
  buildSpecCaptureUrl,
  decodeSpecCaptureToken,
  encodeSpecCapturePayload,
  extractSpecCaptureToken,
  getBrowserCaptureTargetBase,
  hasSpecCaptureToken,
  normalizeCaptureText,
  normalizeSpecCaptureBase,
  sanitizeSpecCapturePayload,
  stripSpecCaptureFromUrl,
} from './specCapture';

const samplePayload = {
  v: 1,
  url: 'https://www.sweetwater.com/store/detail/DSP-X--avcorp-dsp-x',
  title: 'AVCorp DSP-X Audio Processor | Sweetwater',
  text: [
    'AVCorp DSP-X Audio Processor',
    'Model: DSP-X',
    '1U rack processor with 12 mic/line inputs and 8 line outputs.',
    'Inputs:', '12 mic/line', 'Outputs:', '8 line', 'Power consumption: 45 W',
  ].join('\n'),
  capturedAt: '2026-12-22T18:00:00.000Z',
  source: 'bookmarklet' as const,
};

function loadCaptureRuntime() {
  const runtimeSource = fs.readFileSync(path.resolve('browser-extension/capture-runtime.js'), 'utf8');
  const sandbox: Record<string, unknown> = {
    URL,
    URLSearchParams,
    TextEncoder,
    TextDecoder,
    CompressionStream,
    DecompressionStream,
    Blob,
    Response,
    Uint8Array,
    atob,
    btoa,
    console,
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(runtimeSource, sandbox, { filename: 'capture-runtime.js' });
  return sandbox.SchemavCapture as {
    encodePayload: (payload: unknown) => Promise<string>;
    decodeToken: (token: string) => Promise<unknown>;
    buildUrl: (base: string, payload: unknown) => Promise<string>;
    normalizeBase: (base: string) => string;
    sanitizePayload: (payload: unknown) => unknown;
    htmlToText: (html: string) => string;
  };
}

test('capture payload codec round-trips through compressed and plain tokens', async () => {
  const token = await encodeSpecCapturePayload(samplePayload);
  assert.match(token, /^z\./);
  const decoded = await decodeSpecCaptureToken(token);
  assert.ok(decoded);
  assert.equal(decoded.url, samplePayload.url);
  assert.equal(decoded.title, samplePayload.title);
  assert.equal(decoded.source, 'bookmarklet');
  assert.match(decoded.text, /12 mic\/line inputs/);

  const plainJson = JSON.stringify(samplePayload);
  const plainToken = `p.${Buffer.from(plainJson, 'utf8').toString('base64url')}`;
  const plainDecoded = await decodeSpecCaptureToken(plainToken);
  assert.ok(plainDecoded);
  assert.equal(plainDecoded.title, samplePayload.title);

  assert.equal(await decodeSpecCaptureToken(''), null);
  assert.equal(await decodeSpecCaptureToken('x.abc'), null);
  assert.equal(await decodeSpecCaptureToken('z.not-valid-base64!'), null);
  assert.equal(await decodeSpecCaptureToken(`p.${Buffer.from('{bad json').toString('base64url')}`), null);
});

test('capture sanitizer normalizes text, limits size, and rejects unsafe URLs and empty captures', async () => {
  const longText = `Product title\n${'Spec row input output power\n'.repeat(2000)}`;
  const normalized = normalizeCaptureText(`  A\u00a0 B\t\tC \r\n\r\n\r\n D  `, 1000);
  assert.equal(normalized, 'A B | C\n\nD');
  assert.ok(normalizeCaptureText(longText).length <= SPEC_CAPTURE_MAX_TEXT);

  const payload = sanitizeSpecCapturePayload({
    v: 99,
    url: 'javascript:alert(1)',
    title: `  AVCorp   DSP-X  `,
    text: 'AVCorp DSP-X Audio Processor with 8 HDMI inputs and 4 outputs.',
    source: 'unknown',
    capturedAt: 'not a date',
  });
  assert.ok(payload);
  assert.equal(payload.v, 1);
  assert.equal(payload.url, '');
  assert.equal(payload.title, 'AVCorp DSP-X');
  assert.equal(payload.source, 'browser');
  assert.ok(Number.isFinite(Date.parse(payload.capturedAt)));

  assert.equal(sanitizeSpecCapturePayload({ text: 'too short' }), null);
  assert.equal(sanitizeSpecCapturePayload(null), null);
  await assert.rejects(
    () => encodeSpecCapturePayload({ ...samplePayload, text: 'short' }),
    /No readable product text/i
  );
});

test('capture URL helpers read hash/query tokens and remove only the capture parameter', () => {
  const hashUrl = `https://schemav.test/app?tab=lib#${SPEC_CAPTURE_KEY}=z.abc_-123&view=grid`;
  assert.equal(extractSpecCaptureToken(hashUrl), 'z.abc_-123');
  assert.equal(hasSpecCaptureToken(hashUrl), true);
  assert.equal(stripSpecCaptureFromUrl(hashUrl), 'https://schemav.test/app?tab=lib#view=grid');

  const queryUrl = `https://schemav.test/app?${SPEC_CAPTURE_KEY}=z.xyz&keep=1#section`;
  assert.equal(extractSpecCaptureToken(queryUrl), 'z.xyz');
  assert.equal(stripSpecCaptureFromUrl(queryUrl), 'https://schemav.test/app?keep=1#section');

  const protocolUrl = `schemav://capture#${SPEC_CAPTURE_KEY}=z.desktop`;
  assert.equal(extractSpecCaptureToken(protocolUrl), 'z.desktop');
  assert.equal(stripSpecCaptureFromUrl(protocolUrl), protocolUrl);
  assert.equal(extractSpecCaptureToken('https://schemav.test/app#other=1'), null);
  assert.equal(hasSpecCaptureToken('not a url'), false);
  assert.equal(stripSpecCaptureFromUrl('https://schemav.test/app'), 'https://schemav.test/app');
});

test('capture target helpers normalize web and desktop addresses', async () => {
  assert.equal(normalizeSpecCaptureBase('https://schemav.test/'), 'https://schemav.test/');
  assert.equal(normalizeSpecCaptureBase('https://schemav.test/index.html#old'), 'https://schemav.test/index.html');
  assert.equal(normalizeSpecCaptureBase('schemav://capture/'), 'schemav://capture');
  assert.equal(normalizeSpecCaptureBase(''), 'http://localhost:3000/');
  assert.throws(() => normalizeSpecCaptureBase('javascript:alert(1)'), /http:\/\/ or https:\/\//i);

  const webUrl = await buildSpecCaptureUrl('https://schemav.test/', samplePayload);
  assert.ok(webUrl.startsWith(`https://schemav.test/#${SPEC_CAPTURE_KEY}=z.`));
  const desktopUrl = await buildSpecCaptureUrl('schemav://capture', samplePayload);
  assert.ok(desktopUrl.startsWith(`schemav://capture#${SPEC_CAPTURE_KEY}=z.`));

  assert.equal(
    getBrowserCaptureTargetBase({
      location: { protocol: 'https:', origin: 'https://schemav.test', pathname: '/app/' },
    }),
    'https://schemav.test/app/'
  );
  assert.equal(
    getBrowserCaptureTargetBase({
      location: { protocol: 'file:', origin: 'null', pathname: '/dist/index.html' },
    }),
    'schemav://capture'
  );
  assert.equal(
    getBrowserCaptureTargetBase({
      location: { protocol: 'https:', origin: 'https://schemav.test', pathname: '/' },
      desktopEnv: { isElectron: true },
    }),
    'schemav://capture'
  );
});

test('capture runtime strips JSON-LD markup without HTML parsing sinks', () => {
  const runtimeSource = fs.readFileSync(path.resolve('browser-extension/capture-runtime.js'), 'utf8');
  assert.doesNotMatch(runtimeSource, /\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|document\.write|DOMParser/);
  assert.match(runtimeSource, /cloneCleanTree|buildCleanClone/);
  const runtime = loadCaptureRuntime();
  assert.equal(
    runtime.htmlToText('<p>DSP with <b>8 HDMI</b> inputs &amp; 2 outputs</p><script>alert(1)</script>'),
    'DSP with 8 HDMI inputs & 2 outputs'
  );
});

test('bookmarklet and extension runtime use the same capture token format', async () => {
  const runtimeSource = fs.readFileSync(path.resolve('browser-extension/capture-runtime.js'), 'utf8');
  const runtime = loadCaptureRuntime();

  const runtimeToken = await runtime.encodePayload(samplePayload);
  const appDecoded = await decodeSpecCaptureToken(runtimeToken);
  assert.ok(appDecoded);
  assert.equal(appDecoded.text, samplePayload.text);
  assert.equal(appDecoded.source, 'bookmarklet');

  const appToken = await encodeSpecCapturePayload({ ...samplePayload, source: 'extension' });
  const runtimeDecoded = (await runtime.decodeToken(appToken)) as Record<string, unknown> | null;
  assert.ok(runtimeDecoded);
  assert.equal(runtimeDecoded.source, 'extension');
  assert.equal(runtimeDecoded.title, samplePayload.title);

  const built = await runtime.buildUrl('http://localhost:3000', samplePayload);
  assert.ok(built.startsWith(`http://localhost:3000/#${SPEC_CAPTURE_KEY}=z.`));

  const bookmarklet = assembleBrowserCaptureBookmarklet('schemav://capture', runtimeSource);
  assert.ok(bookmarklet.startsWith('javascript:'));
  const code = decodeURIComponent(bookmarklet.slice('javascript:'.length));
  assert.match(code, /SchemavCapture\.extractPagePayload/);
  assert.match(code, /schemav:\/\/capture/);
  assert.match(code, /payload\.source='bookmarklet'/);
});

test('extension popup captures the active tab and opens a local SchemAV capture URL', async () => {
  const runtimeSource = fs.readFileSync(path.resolve('browser-extension/capture-runtime.js'), 'utf8');
  const popupSource = fs.readFileSync(path.resolve('browser-extension/popup.js'), 'utf8');
  const payload = {
    v: 1,
    url: 'https://www.sweetwater.com/store/detail/DSP-X--avcorp-dsp-x',
    title: 'AVCorp DSP-X Audio Processor | Sweetwater',
    text: samplePayload.text,
    capturedAt: '2026-12-22T18:00:00.000Z',
    source: 'browser',
  };

  function createPopupEnv(tabUrl: string, captured: typeof payload | null) {
    const elements = new Map<string, Record<string, any>>();
    const element = (id: string) => {
      if (!elements.has(id)) {
        elements.set(id, {
          value: '',
          textContent: '',
          href: '',
          disabled: false,
          hidden: false,
          attrs: {} as Record<string, string>,
          listeners: {} as Record<string, () => void>,
          addEventListener(type: string, handler: () => void) {
            this.listeners[type] = handler;
          },
          focus() {},
          setAttribute(key: string, value: string) {
            this.attrs[key] = value;
          },
          removeAttribute(key: string) {
            delete this.attrs[key];
          },
          getAttribute(key: string) {
            return this.attrs[key];
          },
        });
      }
      return elements.get(id)!;
    };
    const createdTabs: string[] = [];
    const stored: Record<string, unknown> = {};
    const scriptCalls: Array<{ files?: string[]; func?: unknown }> = [];
    const chrome = {
      storage: {
        local: {
          get: async (key: string) => ({ [key]: stored[key] }),
          set: async (value: Record<string, unknown>) => {
            Object.assign(stored, value);
          },
        },
      },
      tabs: {
        query: async () => [{ id: 7, url: tabUrl }],
        create: async (options: { url: string }) => {
          createdTabs.push(options.url);
          return { id: 9 };
        },
      },
      scripting: {
        executeScript: async (options: { files?: string[]; func?: unknown }) => {
          scriptCalls.push(options);
          if (typeof options.func === 'function') return [{ result: captured }];
          return [];
        },
      },
    };
    const sandbox: Record<string, unknown> = {
      URL,
      URLSearchParams,
      TextEncoder,
      TextDecoder,
      CompressionStream,
      DecompressionStream,
      Blob,
      Response,
      Uint8Array,
      atob,
      btoa,
      console,
      chrome,
      document: { getElementById: element },
    };
    sandbox.globalThis = sandbox;
    const context = vm.createContext(sandbox);
    vm.runInContext(runtimeSource, context, { filename: 'capture-runtime.js' });
    vm.runInContext(popupSource, context, { filename: 'popup.js' });
    return { element, createdTabs, stored, scriptCalls };
  }

  async function waitFor(check: () => boolean) {
    for (let i = 0; i < 100 && !check(); i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.ok(check(), 'condition did not complete in time');
  }

  const okEnv = createPopupEnv('https://www.sweetwater.com/store/detail/DSP-X', payload);
  await waitFor(() => okEnv.element('target-input').value !== '');
  okEnv.element('target-input').value = 'https://schemav.test/';
  okEnv.element('capture-button').listeners.click();
  await waitFor(() => okEnv.createdTabs.length === 1);
  const opened = okEnv.createdTabs[0];
  assert.ok(opened.startsWith(`https://schemav.test/#${SPEC_CAPTURE_KEY}=z.`));
  const decoded = await decodeSpecCaptureToken(extractSpecCaptureToken(opened) || '');
  assert.ok(decoded);
  assert.equal(decoded.source, 'extension');
  assert.equal(decoded.title, payload.title);
  assert.equal(okEnv.stored.schemavCaptureTarget, 'https://schemav.test/');
  assert.deepEqual(Array.from(okEnv.scriptCalls[0].files || []), ['capture-runtime.js']);
  assert.equal(typeof okEnv.scriptCalls[1].func, 'function');
  await waitFor(() => /Captured .* characters/i.test(okEnv.element('status').textContent));
  assert.equal(okEnv.element('status').getAttribute('data-tone'), 'success');

  const blockedEnv = createPopupEnv('chrome://extensions/', payload);
  await waitFor(() => blockedEnv.element('target-input').value !== '');
  blockedEnv.element('capture-button').listeners.click();
  await waitFor(() => /Open a normal http/i.test(blockedEnv.element('status').textContent));
  assert.equal(blockedEnv.createdTabs.length, 0);
  assert.equal(blockedEnv.scriptCalls.length, 0);
  assert.equal(blockedEnv.element('status').getAttribute('data-tone'), 'error');
});

test('browser extension package has valid Manifest V3 metadata and assets', () => {
  const manifest = JSON.parse(fs.readFileSync(path.resolve('browser-extension/manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.action.default_popup, 'popup.html');
  assert.deepEqual(manifest.permissions, ['activeTab', 'scripting', 'storage']);
  assert.equal(manifest.host_permissions, undefined);

  for (const file of ['capture-runtime.js', 'popup.html', 'popup.css', 'popup.js']) {
    assert.ok(fs.existsSync(path.resolve('browser-extension', file)), `${file} missing`);
  }
  const popupHtml = fs.readFileSync(path.resolve('browser-extension/popup.html'), 'utf8');
  assert.match(popupHtml, /src="capture-runtime\.js"/);
  assert.match(popupHtml, /src="popup\.js"/);

  for (const size of [16, 32, 48, 128]) {
    const icon = fs.readFileSync(path.resolve(`browser-extension/icons/icon${size}.png`));
    assert.deepEqual(Array.from(icon.subarray(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10]);
    assert.equal(icon.readUInt32BE(16), size);
    assert.equal(icon.readUInt32BE(20), size);
    assert.equal(manifest.icons[String(size)], `icons/icon${size}.png`);
  }
});
