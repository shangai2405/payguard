import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, { Button, Inline, SectionMessage, Spinner, Stack, Strong, Text } from '@forge/react';
import { LevelLozenge, SeverityLozenge, errorText, where, call, type ReportResponse } from './common';

const TOP_N = 3;

function Card() {
  const [data, setData] = useState<ReportResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [posting, setPosting] = useState(false);
  const [posted, setPosted] = useState<string | null>(null);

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

  const postComment = async () => {
    setPosting(true);
    setPosted(null);
    try {
      const res = await call<{ url?: string }>('postComment');
      setPosted(res.url ? 'Report posted as a comment on this pull request.' : 'Report posted.');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPosting(false);
    }
  };

  if (loading && !data) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner size="small" />
        <Text>Checking payment code…</Text>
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

  if (report.paymentFiles.length === 0) {
    return (
      <Stack space="space.100">
        <LevelLozenge level="clean" />
        <Text>No payment-related changes in this pull request.</Text>
        <Button appearance="subtle" onClick={() => void load(true)} isDisabled={loading}>
          Re-scan
        </Button>
      </Stack>
    );
  }

  const blocked = data.blockOnHigh && report.level === 'high';

  return (
    <Stack space="space.150">
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <LevelLozenge level={report.level} />
        <Text>Score {report.score}/100</Text>
      </Inline>

      <Text>
        {report.counts.high} high · {report.counts.medium} medium · {report.counts.low} low in {report.paymentFiles.length} payment file
        {report.paymentFiles.length === 1 ? '' : 's'}
      </Text>

      {blocked && (
        <SectionMessage appearance="warning">
          <Text>The PayGuard merge check will fail until the high-risk items are fixed.</Text>
        </SectionMessage>
      )}

      {report.findings.slice(0, TOP_N).map((f, i) => (
        <Stack key={`${f.ruleId}-${f.file}-${f.line}-${i}`} space="space.050">
          <Inline space="space.075" alignBlock="center" shouldWrap>
            <SeverityLozenge severity={f.severity} />
            <Strong>{f.title}</Strong>
          </Inline>
          <Text>{where(f)}</Text>
        </Stack>
      ))}

      {report.findings.length > TOP_N && <Text>+{report.findings.length - TOP_N} more in the PayGuard panel on the Overview tab.</Text>}
      {report.truncated && <Text>Large diff: only part of it was analysed.</Text>}

      {posted && (
        <SectionMessage appearance="success">
          <Text>{posted}</Text>
        </SectionMessage>
      )}
      {error && data && (
        <SectionMessage appearance="error">
          <Text>{error}</Text>
        </SectionMessage>
      )}

      <Inline space="space.100" shouldWrap>
        {report.findings.length > 0 && (
          <Button onClick={() => void postComment()} isDisabled={posting || loading}>
            {posting ? 'Posting…' : 'Post report as comment'}
          </Button>
        )}
        <Button appearance="subtle" onClick={() => void load(true)} isDisabled={loading}>
          {loading ? 'Scanning…' : 'Re-scan'}
        </Button>
      </Inline>
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <Card />
  </React.StrictMode>,
);
