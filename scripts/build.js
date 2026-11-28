'use strict';

const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const outDir = path.join(root, 'dist');
const SITE_FILES = ['index.html', 'styles.css', 'script.js'];

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir);
for (const file of SITE_FILES) {
  fs.copyFileSync(path.join(root, file), path.join(outDir, file));
}

// A local asset referenced by the page but missing from SITE_FILES would 404 once deployed.
const html = fs.readFileSync(path.join(outDir, 'index.html'), 'utf8');
const localRefs = [...html.matchAll(/\b(?:src|href)="([^"#?]+)"/g)]
  .map((match) => match[1])
  .filter((ref) => !/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(ref));
const missing = localRefs.filter((ref) => !fs.existsSync(path.join(outDir, ref)));
if (missing.length > 0) {
  console.error(`index.html references files that are not in the build: ${missing.join(', ')}`);
  process.exit(1);
}

console.log(`Built ${SITE_FILES.length} files into dist/: ${SITE_FILES.join(', ')}`);
