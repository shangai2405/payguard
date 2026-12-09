import type { Report, Severity } from './types';

const LABEL: Record<Severity, string> = { high: 'High', medium: 'Medium', low: 'Low' };

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

/** One-line result shown in Bitbucket's merge check panel. */
export function mergeCheckMessage(report: Report, blocked: boolean): string {
  if (report.paymentFiles.length === 0) {
    return 'PayGuard: no payment-related changes in this pull request.';
  }
  if (report.findings.length === 0) {
    return `PayGuard: ${plural(report.paymentFiles.length, 'payment file')} checked, no risks found.`;
  }
  const { high, medium, low } = report.counts;
  const parts = [high && `${high} high`, medium && `${medium} medium`, low && `${low} low`].filter(Boolean).join(', ');
  const top = report.findings[0];
  const where = top.line ? `${top.file}:${top.line}` : top.file;
  const prefix = blocked ? 'PayGuard blocked this merge' : 'PayGuard';
  return `${prefix}: ${parts} risk${report.findings.length === 1 ? '' : 's'} in payment code. Top: ${top.title} (${where}). Open the PayGuard card for details.`;
}

/** Markdown summary posted as a pull request comment on request. */
export function reportToMarkdown(report: Report): string {
  const lines: string[] = [];
  lines.push('### 🛡️ PayGuard payment-risk report');
  lines.push('');
  if (report.paymentFiles.length === 0) {
    lines.push('No payment-related changes found in this pull request.');
    return lines.join('\n');
  }
  const { high, medium, low } = report.counts;
  lines.push(`**Risk level:** ${report.level.toUpperCase()} (score ${report.score}/100) · ${high} high · ${medium} medium · ${low} low`);
  lines.push('');
  lines.push(`**Payment files checked:** ${report.paymentFiles.map((f) => `\`${f}\``).join(', ')}`);
  lines.push('');

  if (report.findings.length === 0) {
    lines.push('No risky patterns found. Nice.');
  } else {
    report.findings.forEach((f, i) => {
      const where = f.line ? `${f.file}:${f.line}` : f.file;
      lines.push(`**${i + 1}. [${LABEL[f.severity]}] ${f.title}** (\`${where}\`)`);
      lines.push('');
      if (f.snippet) {
        lines.push(`\`${f.snippet.replace(/`/g, "'")}\``);
        lines.push('');
      }
      lines.push(`- *Why it matters:* ${f.why}`);
      lines.push(`- *Fix:* ${f.fix}`);
      lines.push(`- *Test before merging:* ${f.chaosTest}`);
      lines.push('');
    });
  }
  if (report.truncated) {
    lines.push('_The diff was large, so only part of it was analysed._');
    lines.push('');
  }
  lines.push('_PayGuard uses pattern checks, so treat findings as prompts for review, not proof of a bug._');
  return lines.join('\n');
}
