// Build 演出分段器 from this folder. No dependencies; run from anywhere:
//   node src/segmenter/build.mjs           apps/segmenter/index.html (hosted: big models stay in apps/segmenter/models/)
//   node src/segmenter/build.mjs --single  also dist/演出分段器.html (one offline file, about 35 MB; not committed)
//   node src/segmenter/build.mjs --check   write nothing; fail if apps/segmenter/index.html is not what this source builds
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = path.dirname(fileURLToPath(import.meta.url)),
  APP = path.join(SRC, '../../apps/segmenter'),
  rd = f => fs.readFileSync(path.join(SRC, f), 'utf8');
const b64 = buf => '\n' + buf.toString('base64').replace(/.{1,1000}/g, '$&\n');

const js = rd('js/ORDER')
  .split('\n')
  .filter(Boolean)
  .map(n => rd(`js/${n}.js`))
  .join('');
new Function(js.replace(/\bimport\.meta\b/g, '({})')); // syntax check: a broken module would only fail in the browser

const page = rd('index.html').replace(/@@([^@]+)@@/g, (_, k) => {
  if (k === 'css') return rd('style.css');
  if (k === 'js') return js;
  const [how, file] = k.split(':');
  if (how === 'text') return rd(file).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  if (how === 'raw') return rd('vendor/' + file);
  if (how === 'b64') return b64(fs.readFileSync(path.join(SRC, 'vendor', file)));
  throw new Error('unknown placeholder ' + k);
});
// every block the code reads with embBytes('id', …) must exist: a missing one only fails when it is used
const missing = [...js.matchAll(/embBytes\('(\w+)'/g)]
  .map(m => m[1])
  .filter(id => !page.includes(`<script id="${id}"`));
if (missing.length) throw new Error('page is missing data blocks: ' + missing.join(', '));

const out = path.join(APP, 'index.html'),
  ver = js.match(/\bVER\s*=\s*'([^']+)'/)[1];
if (process.argv.includes('--check')) {
  if (fs.readFileSync(out, 'utf8') !== page) {
    console.error('apps/segmenter/index.html is out of date: run node src/segmenter/build.mjs');
    process.exit(1);
  }
  console.log('up to date', ver);
} else {
  fs.writeFileSync(out, page);
  console.log('hosted', ver, (Buffer.byteLength(page) / 1e6).toFixed(1) + ' MB');
}
if (process.argv.includes('--single')) {
  const one = page.replace(/ data-src="(models\/[^"]+)">/g, (_, f) => '>' + b64(fs.readFileSync(path.join(APP, f))));
  fs.mkdirSync(path.join(SRC, 'dist'), { recursive: true });
  fs.writeFileSync(path.join(SRC, 'dist/演出分段器.html'), one);
  console.log('single file', (Buffer.byteLength(one) / 1e6).toFixed(1) + ' MB');
}
