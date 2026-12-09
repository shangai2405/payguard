import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button,
  Checkbox,
  Heading,
  HelperMessage,
  Inline,
  Label,
  SectionMessage,
  Spinner,
  Stack,
  Text,
  Textfield,
  Toggle,
} from '@forge/react';
import type { PayGuardConfig, Severity } from '../analyzer/types';
import { SeverityLozenge, call, errorText } from './common';

interface RuleSummary {
  id: string;
  title: string;
  severity: Severity;
  summary: string;
}

function Settings() {
  const [config, setConfig] = useState<PayGuardConfig | null>(null);
  const [rules, setRules] = useState<RuleSummary[]>([]);
  const [paths, setPaths] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    call<{ config: PayGuardConfig; rules: RuleSummary[] }>('getSettings')
      .then((res) => {
        setConfig(res.config);
        setRules(res.rules);
        setPaths(res.config.extraPaymentPaths.join(', '));
      })
      .catch((err) => setMessage({ ok: false, text: errorText(err) }));
  }, []);

  if (!config) {
    return message ? (
      <SectionMessage appearance="error">
        <Text>{message.text}</Text>
      </SectionMessage>
    ) : (
      <Spinner />
    );
  }

  const toggleRule = (id: string, enabled: boolean) => {
    const disabled = new Set(config.disabledRules);
    if (enabled) disabled.delete(id);
    else disabled.add(id);
    setConfig({ ...config, disabledRules: [...disabled] });
  };

  const save = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const extraPaymentPaths = paths
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean);
      const res = await call<{ config: PayGuardConfig }>('saveSettings', { config: { ...config, extraPaymentPaths } });
      setConfig(res.config);
      setPaths(res.config.extraPaymentPaths.join(', '));
      setMessage({ ok: true, text: 'Settings saved. They apply the next time a pull request is scanned.' });
    } catch (err) {
      setMessage({ ok: false, text: errorText(err) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Stack space="space.300">
      <Stack space="space.100">
        <Heading size="medium">PayGuard settings</Heading>
        <Text>PayGuard checks pull requests that touch payment code and flags failure modes reviewers often miss.</Text>
        <SectionMessage appearance="information" title="Turn on the merge check">
          <Text>
            To run PayGuard automatically, a workspace admin enables custom merge checks in Workspace settings, then adds the "PayGuard payment-risk
            check" under this repository's merge check settings. Marking the check as required (Bitbucket Premium) makes it block merges.
          </Text>
        </SectionMessage>
      </Stack>

      <Stack space="space.100">
        <Heading size="small">Merge check behaviour</Heading>
        <Inline space="space.100" alignBlock="center">
          <Toggle
            id="block-on-high"
            isChecked={config.blockOnHigh}
            onChange={() => setConfig({ ...config, blockOnHigh: !config.blockOnHigh })}
          />
          <Label labelFor="block-on-high">Fail the merge check when a high-risk issue is found</Label>
        </Inline>
        <Text>When this is off, PayGuard still reports findings but the check always passes.</Text>
      </Stack>

      <Stack space="space.100">
        <Heading size="small">Extra payment paths</Heading>
        <Label labelFor="extra-paths">Paths to treat as payment code, comma-separated</Label>
        <Textfield id="extra-paths" value={paths} placeholder="e.g. src/ledger/, services/settlement" onChange={(e) => setPaths(e.target.value)} />
        <HelperMessage>
          PayGuard already treats files with names like payment, checkout, billing, refund or webhook, and code that uses Stripe, Razorpay or PayPal,
          as payment code.
        </HelperMessage>
      </Stack>

      <Stack space="space.100">
        <Heading size="small">Checks</Heading>
        {rules.map((rule) => (
          <Stack key={rule.id} space="space.050">
            <Inline space="space.100" alignBlock="center">
              <Checkbox
                id={`rule-${rule.id}`}
                isChecked={!config.disabledRules.includes(rule.id)}
                onChange={(e) => toggleRule(rule.id, Boolean(e.target.checked))}
                label={`${rule.id} · ${rule.title}`}
              />
              <SeverityLozenge severity={rule.severity} />
            </Inline>
            <Text>{rule.summary}</Text>
          </Stack>
        ))}
      </Stack>

      {message && (
        <SectionMessage appearance={message.ok ? 'success' : 'error'}>
          <Text>{message.text}</Text>
        </SectionMessage>
      )}

      <Inline>
        <Button appearance="primary" onClick={() => void save()} isDisabled={saving}>
          {saving ? 'Saving…' : 'Save settings'}
        </Button>
      </Inline>
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <Settings />
  </React.StrictMode>,
);
