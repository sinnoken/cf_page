// Load the app's whole module in Node with an inert page, so tests can call its functions directly.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
export const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = f => fs.readFileSync(path.join(SRC, f), 'utf8');
export const gz = f => JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(SRC, f))));

// an element that accepts anything: any property is another inert element, any call returns one
const inert = () => {
  const store = {};
  const p = new Proxy(function () {}, {
    get(_, k) {
      if (k in store) return store[k];
      if (k === Symbol.toPrimitive) return () => '';
      if (k === Symbol.iterator) return function* () {};
      if (k === 'then') return undefined;
      if (['value', 'textContent', 'innerHTML', 'id', 'className', 'title'].includes(k)) return '';
      if (['checked', 'hidden', 'disabled', 'open'].includes(k)) return false;
      if (['length', 'width', 'height', 'clientWidth', 'clientHeight', 'scrollTop', 'currentTime'].includes(k)) return 0;
      return inert();
    },
    set: (_, k, v) => ((store[k] = v), true),
    apply: () => inert(),
    construct: () => inert()
  });
  return p;
};
export function app(names) {
  const els = {},
    q = s => (els[s] ||= inert());
  const document = new Proxy({}, { get: (_, k) => (k === 'querySelector' ? q : k === 'querySelectorAll' ? () => [] : k === 'getElementById' ? () => null : inert()) });
  const none = new Proxy({}, { get: (_, k) => (k === 'getItem' ? () => null : () => {}) });
  const Inert = inert();
  const sb = {
    document,
    localStorage: none,
    location: { search: '', href: 'file:///test', protocol: 'file:', hash: '' },
    navigator: { userAgent: 'node', hardwareConcurrency: 2 },
    console, performance, URL, URLSearchParams, TextDecoder, TextEncoder, Blob, Response, DecompressionStream, atob, btoa, crypto, AbortController, AbortSignal,
    // short waits are part of what is tested; timers that only tidy up the page (toasts) never fire
    setTimeout: (f, ms = 0) => (ms > 0 && ms < 1000 && setTimeout(f, ms), 0), clearTimeout() {}, setInterval: () => 0, clearInterval() {}, requestAnimationFrame: () => 0,
    addEventListener() {}, removeEventListener() {}, matchMedia: () => inert(), getComputedStyle: () => inert(),
    indexedDB: Inert, caches: Inert, ResizeObserver: Inert, MutationObserver: Inert, IntersectionObserver: Inert, Option: Inert, Audio: class { set src(_) { queueMicrotask(() => this.onerror()); } }, fetch: () => Promise.reject(new Error('no network in tests'))
  };
  sb.window = sb.self = sb.globalThis = sb;
  vm.createContext(sb);
  vm.runInContext(rd('vendor/opencc-cn2t.js'), sb);
  const js = rd('js/ORDER').split('\n').filter(Boolean).map(n => rd(`js/${n}.js`)).join('');
  vm.runInContext(js + `\n;globalThis.__X = { ${names.join(', ')} };`, sb, { filename: 'app.js' });
  return sb.__X;
}
