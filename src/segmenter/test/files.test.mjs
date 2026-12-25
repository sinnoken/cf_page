// A picked file that the browser can no longer read (moved, changed, its drive unplugged).
import test from 'node:test';
import assert from 'node:assert/strict';
import { app } from './load.mjs';
const X = app(['S', 'rb', 'openFile', 'setToast: f => (toast = f)']);
const dom = (name, message) => Object.assign(new Error(message), { name }),
  gone = dom('NotReadableError', 'The requested file could not be read, typically due to permission problems that have occurred after a reference to a file was acquired.'),
  file = (err, name = 'show.mp4') => ({ name, size: 1e6, slice: () => ({ arrayBuffer: () => Promise.reject(err) }), arrayBuffer: () => Promise.reject(err) });
test('a read the browser refuses says what happened and what to do, in the user\'s language', async () => {
  for (const e of [gone, dom('NotFoundError', 'A requested file or directory could not be found at the time an operation was processed.')])
    await assert.rejects(X.rb(file(e), 0, 16), /^Error: 讀不到這個檔案了.*請重新開啟這個檔案$/);
});
test('other errors pass unchanged', async () => {
  const e = new RangeError('Array buffer allocation failed');
  await assert.rejects(X.rb(file(e), 0, 16), x => x === e);
});
test('opening such a file: one message, nothing left half open', async () => {
  const said = [];
  X.setToast(m => said.push(m));
  await X.openFile(file(gone));
  assert.equal(said.length, 1);
  assert.match(said[0], /^讀不到這個檔案了/);
  assert.equal(X.S.opening, false);
  assert.equal(X.S.file, null);
});
