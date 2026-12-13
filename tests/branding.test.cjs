'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const ext = path.join(root, 'extension');
const read = file => fs.readFileSync(path.join(ext, file), 'utf8');

test('manifest declares YaUnmute · by lilpitsaq and all packaged files exist', () => {
  const manifest = JSON.parse(read('manifest.json'));
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.name, 'YaUnmute · by lilpitsaq');
  assert.equal(manifest.short_name, 'YaUnmute');
  assert.equal(manifest.author, 'lilpitsaq');
  assert.equal(manifest.action.default_popup, 'popup.html');
  assert.equal(manifest.background.service_worker, 'worker.js');
  assert.ok(fs.existsSync(path.join(ext, manifest.background.service_worker)));
  assert.ok(fs.existsSync(path.join(ext, manifest.action.default_popup)));
  assert.ok(fs.existsSync(path.join(ext, 'library.html')));
  assert.ok(fs.existsSync(path.join(ext, 'library.js')));
  assert.ok(fs.existsSync(path.join(ext, 'library.css')));

  for (const scriptBlock of manifest.content_scripts) {
    for (const file of [...(scriptBlock.js || []), ...(scriptBlock.css || [])]) {
      assert.ok(fs.existsSync(path.join(ext, file)), `missing content script asset: ${file}`);
    }
  }
});

test('all manifest PNG icons are valid PNG images with exact dimensions', () => {
  const manifest = JSON.parse(read('manifest.json'));
  for (const [size, relPath] of Object.entries(manifest.icons)) {
    const buf = fs.readFileSync(path.join(ext, relPath));
    assert.deepEqual([...buf.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], relPath);
    assert.equal(buf.readUInt32BE(16), Number(size), `${relPath} width`);
    assert.equal(buf.readUInt32BE(20), Number(size), `${relPath} height`);
    assert.equal(manifest.action.default_icon[size], relPath);
  }
  assert.ok(fs.existsSync(path.join(ext, 'icons/logo.svg')));
});

test('HTML, UI scripts and README carry consistent YaUnmute · by lilpitsaq branding', () => {
  assert.ok(read('popup.html').includes('YaUnmute · by lilpitsaq'));
  assert.ok(read('popup.html').includes('by lilpitsaq'));
  assert.ok(read('library.html').includes('Фонотека · YaUnmute'));
  assert.ok(read('library.html').includes('by lilpitsaq'));
  assert.ok(read('search.js').includes('YaUnmute · by lilpitsaq'));
  assert.ok(fs.readFileSync(path.join(root, 'README.md'), 'utf8').includes('YaUnmute · by lilpitsaq'));
});
