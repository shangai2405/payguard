import kvs from '@forge/kvs';
import { RULE_IDS } from './analyzer/rules';
import { DEFAULT_CONFIG, type PayGuardConfig, type Report } from './analyzer/types';

/** Forge storage keys cannot contain the braces Bitbucket wraps UUIDs in. */
export function unwrapUuid(uuid: string): string {
  return uuid.replace(/^\{|\}$/g, '');
}

const configKey = (repoUuid: string) => `config:${unwrapUuid(repoUuid)}`;
const reportKey = (repoUuid: string, prId: number | string) => `report:${unwrapUuid(repoUuid)}:${prId}`;

export interface StoredReport {
  report: Report;
  sourceCommit?: string;
  /** Serialized config the report was produced with, so config changes invalidate it. */
  configFingerprint?: string;
  trigger: 'merge-check' | 'card';
}

const MAX_STORED_FINDINGS = 100;

export function sanitizeConfig(input: Partial<PayGuardConfig> | undefined): PayGuardConfig {
  const extra = Array.isArray(input?.extraPaymentPaths) ? input!.extraPaymentPaths : DEFAULT_CONFIG.extraPaymentPaths;
  const disabled = Array.isArray(input?.disabledRules) ? input!.disabledRules : DEFAULT_CONFIG.disabledRules;
  return {
    blockOnHigh: typeof input?.blockOnHigh === 'boolean' ? input.blockOnHigh : DEFAULT_CONFIG.blockOnHigh,
    extraPaymentPaths: extra
      .filter((p): p is string => typeof p === 'string')
      .map((p) => p.trim())
      .filter((p) => p.length > 0 && p.length <= 200)
      .slice(0, 50),
    disabledRules: disabled.filter((id): id is string => typeof id === 'string' && RULE_IDS.includes(id)),
  };
}

export async function getConfig(repoUuid: string): Promise<PayGuardConfig> {
  const stored = await kvs.get<PayGuardConfig>(configKey(repoUuid));
  return sanitizeConfig(stored);
}

export async function saveConfig(repoUuid: string, config: Partial<PayGuardConfig>): Promise<PayGuardConfig> {
  const clean = sanitizeConfig(config);
  await kvs.set(configKey(repoUuid), clean);
  return clean;
}

export async function getStoredReport(repoUuid: string, prId: number | string): Promise<StoredReport | undefined> {
  return kvs.get<StoredReport>(reportKey(repoUuid, prId));
}

export async function storeReport(repoUuid: string, prId: number | string, stored: StoredReport): Promise<void> {
  const report = { ...stored.report, findings: stored.report.findings.slice(0, MAX_STORED_FINDINGS) };
  await kvs.set(reportKey(repoUuid, prId), { ...stored, report });
}

export function configFingerprint(config: PayGuardConfig): string {
  return JSON.stringify([config.extraPaymentPaths, [...config.disabledRules].sort()]);
}
