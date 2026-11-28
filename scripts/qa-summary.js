'use strict';

// Turns a Playwright JSON report into Markdown for the GitHub Actions run summary.
// Usage: node scripts/qa-summary.js <results.json> <title> <target> [report-url]
const fs = require('node:fs');

const [resultsPath, title = 'Browser QA', target = '', reportUrl = ''] = process.argv.slice(2);
const ICON = { expected: '✅', unexpected: '❌', flaky: '⚠️', skipped: '⏭️' };
const cell = (text) => String(text).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
// Keeps the assertion plus its Expected/Received lines, which follow a blank line.
const shortError = (text = '') =>
  text
    .replace(/\x1b\[[0-9;]*m/g, '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 3)
    .join(' · ');

const lines = [`### ${title}`, ''];
if (target) lines.push(`Tested: ${target}`, '');
const reportLine = reportUrl
  ? `Screenshots, steps and failure traces: [download the report](${reportUrl}), unzip it and open \`html/index.html\`. To open failure traces, run \`npx playwright show-report html\` in the unzipped folder.`
  : '';

let report;
try {
  report = JSON.parse(fs.readFileSync(resultsPath, 'utf8'));
} catch {
  lines.push('No results: the QA run did not finish. See the job log.');
  if (reportLine) lines.push('', reportLine);
  console.log(lines.join('\n'));
  process.exit(0);
}

const rows = new Map();
const projects = [];
const counts = { expected: 0, unexpected: 0, flaky: 0, skipped: 0 };
const failures = [];

function walk(suite, parents) {
  const titles = suite.title ? [...parents, suite.title] : parents;
  for (const spec of suite.specs ?? []) {
    const name = [...titles, spec.title].join(' › ');
    for (const result of spec.tests) {
      if (!projects.includes(result.projectName)) projects.push(result.projectName);
      counts[result.status] = (counts[result.status] ?? 0) + 1;
      const seconds = result.results.reduce((sum, attempt) => sum + attempt.duration, 0) / 1000;
      if (!rows.has(name)) rows.set(name, {});
      rows.get(name)[result.projectName] = `${ICON[result.status] ?? result.status} ${seconds.toFixed(1)}s`;
      if (result.status === 'unexpected') {
        const last = result.results.at(-1);
        failures.push({ name, project: result.projectName, message: shortError(last?.error?.message) });
      }
    }
  }
  for (const child of suite.suites ?? []) walk(child, titles);
}
// Top-level suites are spec files; their titles are file names, not test names.
for (const fileSuite of report.suites ?? []) walk({ ...fileSuite, title: '' }, []);

const seconds = ((report.stats?.duration ?? 0) / 1000).toFixed(1);
lines.push(
  `**${counts.expected} passed** · ${counts.unexpected} failed · ${counts.flaky} flaky · ${counts.skipped} skipped · ${seconds} s`,
  '',
  `| Test | ${projects.map(cell).join(' | ')} |`,
  `| --- | ${projects.map(() => '---').join(' | ')} |`,
  ...[...rows].map(([name, byProject]) => `| ${cell(name)} | ${projects.map((p) => byProject[p] ?? '—').join(' | ')} |`),
);
if (failures.length > 0) {
  lines.push('', '#### Failures', '');
  for (const failure of failures) lines.push(`- **${cell(failure.name)}** (${failure.project}): ${cell(failure.message)}`);
}
if (reportLine) lines.push('', reportLine);
console.log(lines.join('\n'));
