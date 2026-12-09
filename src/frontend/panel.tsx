import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, { Box, Button, CodeBlock, Heading, Inline, SectionMessage, Spinner, Stack, Strong, Text, xcss } from '@forge/react';
import type { Finding } from '../analyzer/types';
import { LevelLozenge, SeverityLozenge, errorText, languageFor, where, call, type ReportResponse } from './common';

const findingBox = xcss({
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'border.radius',
  padding: 'space.150',
});

function FindingDetails({ finding, index }: { finding: Finding; index: number }) {
  return (
    <Box xcss={findingBox}>
      <Stack space="space.100">
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <SeverityLozenge severity={finding.severity} />
          <Strong>
            {index + 1}. {finding.title}
          </Strong>
          <Text>{where(finding)}</Text>
        </Inline>
        {finding.snippet && <CodeBlock text={finding.snippet} language={languageFor(finding.file)} />}
        <Text>
          <Strong>Why it matters: </Strong>
          {finding.why}
        </Text>
        <Text>
          <Strong>How to fix: </Strong>
          {finding.fix}
        </Text>
        <Text>
          <Strong>Test this before merging: </Strong>
          {finding.chaosTest}
        </Text>
      </Stack>
    </Box>
  );
}

function Panel() {
  const [data, setData] = useState<ReportResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (force: boolean) => {
    setLoading(true);
    setError(null);
    try {
      setData(await call<ReportResponse>('getReport', { force }));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(false);
  }, [load]);

  if (loading && !data) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner size="small" />
        <Text>PayGuard is checking the payment code in this pull request…</Text>
      </Inline>
    );
  }

  if (error && !data) {
    return (
      <SectionMessage appearance="error" title="PayGuard couldn't scan this pull request">
        <Text>{error}</Text>
        <Button onClick={() => void load(true)}>Try again</Button>
      </SectionMessage>
    );
  }

  if (!data) return null;
  const { report } = data;

  return (
    <Stack space="space.200">
      <Inline space="space.150" alignBlock="center" spread="space-between" shouldWrap>
        <Inline space="space.100" alignBlock="center">
          <LevelLozenge level={report.paymentFiles.length === 0 ? 'clean' : report.level} />
          {report.paymentFiles.length > 0 && <Text>Risk score {report.score}/100</Text>}
        </Inline>
        <Button appearance="subtle" onClick={() => void load(true)} isDisabled={loading}>
          {loading ? 'Scanning…' : 'Re-scan'}
        </Button>
      </Inline>

      {report.paymentFiles.length === 0 ? (
        <Text>This pull request doesn't touch payment code, so there is nothing for PayGuard to check.</Text>
      ) : (
        <Stack space="space.100">
          <Text>
            <Strong>Payment files checked: </Strong>
            {report.paymentFiles.join(', ')}
          </Text>
          <Text>
            {report.counts.high} high · {report.counts.medium} medium · {report.counts.low} low · {report.filesScanned} files in the diff
          </Text>
        </Stack>
      )}

      {report.paymentFiles.length > 0 && report.findings.length === 0 && (
        <SectionMessage appearance="success" title="Looks solid">
          <Text>None of PayGuard's checks found a problem in the payment code you changed.</Text>
        </SectionMessage>
      )}

      {report.findings.length > 0 && (
        <Stack space="space.150">
          <Heading size="small">What PayGuard found</Heading>
          {report.findings.map((f, i) => (
            <FindingDetails key={`${f.ruleId}-${f.file}-${f.line}-${i}`} finding={f} index={i} />
          ))}
        </Stack>
      )}

      {report.truncated && (
        <SectionMessage appearance="warning">
          <Text>This diff is very large, so PayGuard only analysed part of it.</Text>
        </SectionMessage>
      )}
      {error && (
        <SectionMessage appearance="error">
          <Text>{error}</Text>
        </SectionMessage>
      )}
      <Text>
        PayGuard uses pattern checks on the changed code. Treat findings as prompts for review rather than proof of a bug. Rules can be switched off in
        Repository settings → PayGuard.
      </Text>
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <Panel />
  </React.StrictMode>,
);
