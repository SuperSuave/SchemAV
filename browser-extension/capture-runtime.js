(function (root) {
  'use strict';

  var MAX_TEXT = 24000;
  var MIN_TEXT = 20;
  var REMOVE_SELECTOR = [
    'script',
    'style',
    'noscript',
    'template',
    'svg',
    'canvas',
    'iframe',
    'object',
    'embed',
    'video',
    'audio',
    'source',
    'track',
    'picture',
    'img',
    'map',
    'area',
    'link',
    'meta',
    'base',
    'button',
    'input',
    'select',
    'textarea',
    'option',
    'optgroup',
    'nav',
    'footer',
    'dialog',
    '[role="navigation"]',
    '[role="contentinfo"]',
    '[role="search"]',
    '[role="dialog"]',
    '[role="banner"]',
    '[aria-modal="true"]',
    '[aria-hidden="true"]',
    '[hidden]',
    '[style*="display:none" i]',
    '[style*="display: none" i]',
    '[style*="visibility:hidden" i]',
    '[style*="visibility: hidden" i]',
    '.sr-only',
    '.visually-hidden',
    '.visuallyhidden',
    '.screen-reader-text',
    '[class*="cookie" i]',
    '[id*="cookie" i]',
    '[class*="consent" i]',
    '[id*="consent" i]',
    '[class*="newsletter" i]',
    '[id*="newsletter" i]',
    '[class*="breadcrumb" i]',
    '[id*="breadcrumb" i]',
    '[class*="toast" i]',
    '[id*="toast" i]',
    '[class*="chat-widget" i]',
    '[id*="chat-widget" i]',
  ].join(',');
  var HEADER_SELECTOR = 'header, #header, .site-header, .global-header';
  var NOISE_FORM_PATTERN =
    /search|newsletter|subscribe|sign-?in|log-?in|cart|checkout|currency|locale|language|country|postal|quote|cookie|consent|survey|feedback/;
  var PRODUCT_AREA_SELECTOR =
    'main, article, [role="main"], [itemtype*="schema.org/Product"]';

  function normalizeText(value, maxChars) {
    var limit = maxChars || MAX_TEXT;
    var text = String(value || '')
      .replace(/\u0000/g, '')
      .replace(/[\u0001-\u0008\u000b\u000c\u000e-\u001f]/g, ' ')
      .replace(/\u00a0/g, ' ')
      .replace(/\u200b/g, '')
      .replace(/\r\n?/g, '\n')
      .replace(/\t+/g, ' | ')
      .replace(/[ \f\v]+/g, ' ')
      .split('\n')
      .map(function (line) {
        return line.trim();
      })
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    if (text.length > limit) {
      var cut = text.slice(0, limit);
      var breakAt = cut.lastIndexOf('\n');
      if (breakAt > limit * 0.7) cut = cut.slice(0, breakAt);
      text = cut.trim();
    }
    return text;
  }

  function compactLength(value) {
    return String(value || '').replace(/\s+/g, '').length;
  }

  function cleanInline(value) {
    return String(value || '').replace(/\s+/g, ' ').trim();
  }

  function sanitizeUrl(value) {
    var text = String(value || '').trim();
    if (!text) return '';
    try {
      var parsed = new URL(text);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : '';
    } catch (error) {
      return '';
    }
  }

  function sanitizePayload(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var text = normalizeText(raw.text, MAX_TEXT);
    if (compactLength(text) < MIN_TEXT) return null;
    var source =
      raw.source === 'extension' || raw.source === 'bookmarklet' ? raw.source : 'browser';
    var capturedAt =
      typeof raw.capturedAt === 'string' && !isNaN(Date.parse(raw.capturedAt))
        ? raw.capturedAt
        : new Date().toISOString();
    return {
      v: 1,
      url: sanitizeUrl(raw.url),
      title: cleanInline(raw.title).slice(0, 200),
      text: text,
      capturedAt: capturedAt,
      source: source,
    };
  }

  function bytesToBase64Url(bytes) {
    var binary = '';
    var chunk = 0x8000;
    for (var i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function base64UrlToBytes(value) {
    var b64 = String(value || '').replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    var binary = atob(b64);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  async function deflateBytes(bytes) {
    if (
      typeof CompressionStream === 'undefined' ||
      typeof Blob === 'undefined' ||
      typeof Response === 'undefined'
    ) {
      return null;
    }
    try {
      var stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    } catch (error) {
      return null;
    }
  }

  async function inflateBytes(bytes) {
    var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  async function encodePayload(raw) {
    var payload = sanitizePayload(raw);
    if (!payload) throw new Error('No readable product text was found on this page.');
    var bytes = new TextEncoder().encode(JSON.stringify(payload));
    var packed = await deflateBytes(bytes);
    if (packed && packed.length > 0) return 'z.' + bytesToBase64Url(packed);
    return 'p.' + bytesToBase64Url(bytes);
  }

  async function decodeToken(token) {
    try {
      var value = String(token || '').trim();
      var prefix = value.slice(0, 2);
      var bytes = base64UrlToBytes(value.slice(2));
      if (prefix === 'z.') bytes = await inflateBytes(bytes);
      else if (prefix !== 'p.') return null;
      return sanitizePayload(JSON.parse(new TextDecoder().decode(bytes)));
    } catch (error) {
      return null;
    }
  }

  function normalizeBase(baseUrl) {
    var value = String(baseUrl || '').trim() || 'http://localhost:3000';
    if (/^schemav:/i.test(value)) {
      var custom = value.replace(/#.*$/, '').replace(/\/+$/, '');
      return custom || 'schemav://capture';
    }
    var parsed = new URL(value);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('The SchemAV address must start with http:// or https://.');
    }
    parsed.hash = '';
    return parsed.toString();
  }

  async function buildUrl(baseUrl, payload) {
    var target = normalizeBase(baseUrl);
    var token = await encodePayload(payload);
    return target + '#spec-capture=' + token;
  }

  function decodeBasicEntities(value) {
    return String(value || '')
      .replace(/&#x([0-9a-f]+);/gi, function (_match, hex) {
        try {
          return String.fromCodePoint(parseInt(hex, 16));
        } catch (error) {
          return ' ';
        }
      })
      .replace(/&#(\d+);/g, function (_match, dec) {
        try {
          return String.fromCodePoint(parseInt(dec, 10));
        } catch (error) {
          return ' ';
        }
      })
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'");
  }

  // Strip markup without assigning innerHTML, so strict Trusted Types CSP pages work.
  function plainTextFromHtml(html) {
    var text = String(html || '')
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ');
    return cleanInline(decodeBasicEntities(text));
  }

  function readJsonLd() {
    var lines = [];
    var seen = {};
    function isProductType(type) {
      if (Array.isArray(type)) {
        return type.some(function (entry) {
          return String(entry || '').toLowerCase().replace(/^https?:\/\/schema\.org\//, '') === 'product';
        });
      }
      return String(type || '').toLowerCase().replace(/^https?:\/\/schema\.org\//, '') === 'product';
    }
    function valueText(value) {
      if (Array.isArray(value)) value = value[0];
      if (value && typeof value === 'object') value = value.name || value.value || '';
      return cleanInline(value);
    }
    function add(label, value) {
      var text = cleanInline(value);
      if (!text) return;
      var key = label + '=' + text.toLowerCase();
      if (seen[key]) return;
      seen[key] = true;
      lines.push(label + ': ' + text);
    }
    function addProduct(product) {
      add('Brand', valueText(product.brand));
      var model = valueText(product.mpn) || valueText(product.model) || valueText(product.sku);
      if (model) add('Model', model);
      add('Product', valueText(product.name));
      add('Category', valueText(product.category));
      var description = plainTextFromHtml(product.description);
      if (description) add('Description', description.slice(0, 3000));
    }
    function walk(node) {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) {
        node.forEach(walk);
        return;
      }
      if (isProductType(node['@type'])) addProduct(node);
      if (node['@graph']) walk(node['@graph']);
      if (node.mainEntity) walk(node.mainEntity);
      if (node.itemListElement) walk(node.itemListElement);
    }
    try {
      var scripts = document.querySelectorAll('script[type="application/ld+json"]');
      for (var i = 0; i < scripts.length; i += 1) {
        try {
          walk(JSON.parse(scripts[i].textContent || ''));
        } catch (error) {
          // Ignore malformed JSON-LD blocks from the page.
        }
      }
    } catch (error) {
      // Ignore unavailable JSON-LD.
    }
    return lines.join('\n');
  }

  function shouldSkipElement(source) {
    var tag = source.tagName || '';
    if (tag === 'HTML' || tag === 'HEAD' || tag === 'BODY') return true;
    try {
      if (source.matches(REMOVE_SELECTOR)) return true;
    } catch (error) {
      // Ignore selector errors on unusual document types.
    }
    var inProduct = Boolean(source.closest && source.closest(PRODUCT_AREA_SELECTOR));

    if (tag === 'FORM') {
      var signature = [
        source.getAttribute('action') || '',
        source.getAttribute('name') || '',
        source.id || '',
        typeof source.className === 'string' ? source.className : '',
        source.getAttribute('role') || '',
      ]
        .join(' ')
        .toLowerCase();
      if (NOISE_FORM_PATTERN.test(signature)) return true;
      var structured = Boolean(source.querySelector('table, dl, [itemprop], h1, h2, h3'));
      var length = compactLength(source.textContent || '');
      // Keep product wrappers such as ASP.NET's page-wide form, but drop short search or signup forms.
      if (!structured && (inProduct ? length < 160 : length < 300)) return true;
    }

    if (tag === 'HEADER' || (source.matches && source.matches(HEADER_SELECTOR))) {
      if (!inProduct) {
        var namedSiteHeader = Boolean(
          source.matches && source.matches('#header, .site-header, .global-header')
        );
        var hasNav = Boolean(source.querySelector('nav, [role="navigation"]'));
        var hasHeading = Boolean(source.querySelector('h1, h2'));
        if (namedSiteHeader || hasNav || !hasHeading) return true;
      }
    }

    if (tag === 'ASIDE' && !inProduct) {
      var hasSpecBlock = Boolean(source.querySelector('table, dl'));
      if (!hasSpecBlock || compactLength(source.textContent || '') < 120) return true;
    }

    return false;
  }

  // Build a clean copy node-by-node. Deep cloneNode(true) can load cloned images and fire
  // their inline handlers, and assigning innerHTML fails on strict Trusted Types pages.
  function cloneCleanTree(source) {
    if (source.nodeType === 3) return document.createTextNode(source.nodeValue || '');
    if (source.nodeType !== 1) return null;
    if (shouldSkipElement(source)) return null;
    var tag = (source.tagName || '').toLowerCase();
    var copy = document.createElement(tag.indexOf('-') >= 0 ? 'div' : tag);
    var className = source.getAttribute('class');
    if (className) copy.setAttribute('class', className);
    if (source.hasAttribute('open')) copy.setAttribute('open', '');
    var colspan = source.getAttribute('colspan');
    if (colspan) copy.setAttribute('colspan', colspan);
    var rowspan = source.getAttribute('rowspan');
    if (rowspan) copy.setAttribute('rowspan', rowspan);
    var children = source.childNodes;
    for (var i = 0; i < children.length; i += 1) {
      var childCopy = cloneCleanTree(children[i]);
      if (childCopy) copy.appendChild(childCopy);
    }
    return copy;
  }

  function buildCleanClone(element) {
    var wrapper = document.createElement('div');
    if (element === document.body || element === document.documentElement) {
      var children = element.childNodes || [];
      for (var i = 0; i < children.length; i += 1) {
        var childCopy = cloneCleanTree(children[i]);
        if (childCopy) wrapper.appendChild(childCopy);
      }
    } else {
      var clean = cloneCleanTree(element);
      if (clean) wrapper.appendChild(clean);
    }
    return wrapper;
  }

  function extractTextFromElement(element) {
    if (!element) return '';
    var holder = document.createElement('div');
    try {
      holder.setAttribute('aria-hidden', 'true');
      holder.style.position = 'fixed';
      holder.style.left = '-100000px';
      holder.style.top = '0';
      holder.style.width = '1200px';
      holder.style.height = 'auto';
      holder.style.overflow = 'hidden';
      holder.style.opacity = '0';
      holder.style.pointerEvents = 'none';
      holder.style.zIndex = '-1';
      var clean = buildCleanClone(element);
      holder.appendChild(clean);
      var parent = document.body || document.documentElement;
      if (!parent) return '';
      parent.appendChild(holder);
      var rendered =
        typeof holder.innerText === 'string' && holder.innerText
          ? holder.innerText
          : clean.textContent || holder.textContent || '';
      return normalizeText(rendered, MAX_TEXT);
    } catch (error) {
      return '';
    } finally {
      if (holder.parentNode) holder.parentNode.removeChild(holder);
    }
  }

  function extractVisibleText() {
    var selectors = [
      'main',
      '[role="main"]',
      '#product-details',
      '.product-details',
      '.product-info',
      '.product-description',
      '.pdp',
      '[itemtype*="schema.org/Product"]',
      'article',
    ];
    var best = '';
    for (var s = 0; s < selectors.length; s += 1) {
      var nodes;
      try {
        nodes = document.querySelectorAll(selectors[s]);
      } catch (error) {
        continue;
      }
      var limit = Math.min(nodes.length, 3);
      for (var i = 0; i < limit; i += 1) {
        var candidate = extractTextFromElement(nodes[i]);
        if (candidate.length > best.length) best = candidate;
        if (best.length > 8000) break;
      }
      if (best.length > 8000) break;
    }
    if (best.length >= 350) return best;
    var bodyText = extractTextFromElement(document.body);
    return bodyText.length > best.length ? bodyText : best;
  }

  function extractPagePayload() {
    var title = cleanInline(document.title || '').slice(0, 200);
    var jsonLd = readJsonLd();
    var visible = extractVisibleText();
    var parts = [];
    // A title alone is not a usable capture; let the caller show a clear message
    // when specs are missing, behind a login, or only in an image.
    if (compactLength(visible) >= 20 || compactLength(jsonLd) >= 20) {
      if (title) parts.push(title);
      if (jsonLd) parts.push(jsonLd);
      if (visible) parts.push(visible);
    }
    return {
      v: 1,
      url: sanitizeUrl(location.href),
      title: title,
      text: normalizeText(parts.join('\n\n'), MAX_TEXT),
      capturedAt: new Date().toISOString(),
      source: 'browser',
    };
  }

  root.SchemavCapture = {
    maxText: MAX_TEXT,
    normalizeText: normalizeText,
    sanitizePayload: sanitizePayload,
    encodePayload: encodePayload,
    decodeToken: decodeToken,
    normalizeBase: normalizeBase,
    buildUrl: buildUrl,
    htmlToText: plainTextFromHtml,
    extractPagePayload: extractPagePayload,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
