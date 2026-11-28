'use strict';

// node:test reporter that writes a Markdown summary for the GitHub Actions run page.
const cell = (text) => String(text).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');

module.exports = async function* markdownSummary(source) {
  const names = [];
  const topLevel = [];
  const failures = [];
  let summary = null;

  for await (const { type, data } of source) {
    if (type === 'test:start') {
      names[data.nesting] = data.name;
    } else if (type === 'test:pass' || type === 'test:fail') {
      const failed = type === 'test:fail';
      if (data.nesting === 0) {
        topLevel.push({ name: data.name, failed, skipped: Boolean(data.skip), ms: data.details?.duration_ms ?? 0 });
      }
      const error = data.details?.error;
      // A parent only fails because a subtest did; report the subtest instead.
      if (failed && error?.failureType !== 'subtestsFailed') {
        const path = [...names.slice(0, data.nesting), data.name].join(' › ');
        const message = (error?.cause?.message ?? error?.message ?? 'failed').split('\n')[0];
        failures.push({ path, message });
      }
    } else if (type === 'test:summary' && data.file === undefined) {
      summary = data;
    }
  }

  const passedTop = topLevel.filter((t) => !t.failed).length;
  const counts = summary?.counts;
  const lines = ['### Unit tests', ''];
  lines.push(
    counts
      ? `**${counts.passed} passed** · ${counts.failed} failed · ${counts.skipped} skipped · ${((summary.duration_ms ?? 0) / 1000).toFixed(1)} s`
      : `**${passedTop} of ${topLevel.length} test groups passed**`,
    '',
    `<details><summary>${topLevel.length} test groups</summary>`,
    '',
    '| Test | Result | Time |',
    '| --- | --- | --- |',
    ...topLevel.map((t) => `| ${cell(t.name)} | ${t.failed ? '❌ failed' : t.skipped ? '⏭️ skipped' : '✅ passed'} | ${t.ms.toFixed(1)} ms |`),
    '',
    '</details>',
  );
  if (failures.length > 0) {
    lines.push('', '#### Failures', '', ...failures.map((f) => `- **${cell(f.path)}**: ${cell(f.message)}`));
  }
  yield `${lines.join('\n')}\n`;
};
