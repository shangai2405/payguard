import React from 'react';
import { Lozenge } from '@forge/react';
import { invoke } from '@forge/bridge';
import type { Finding, Report, RiskLevel, Severity } from '../analyzer/types';

export interface ReportResponse {
  report: Report;
  prTitle: string;
  blockOnHigh: boolean;
  fromCache: boolean;
}

export const SEVERITY_LABEL: Record<Severity, string> = { high: 'High', medium: 'Medium', low: 'Low' };

export function SeverityLozenge({ severity }: { severity: Severity }) {
  const appearance = severity === 'high' ? 'removed' : severity === 'medium' ? 'moved' : 'default';
  return <Lozenge appearance={appearance}>{SEVERITY_LABEL[severity]}</Lozenge>;
}

export function LevelLozenge({ level }: { level: RiskLevel }) {
  switch (level) {
    case 'high':
      return (
        <Lozenge appearance="removed" isBold>
          High risk
        </Lozenge>
      );
    case 'medium':
      return (
        <Lozenge appearance="moved" isBold>
          Medium risk
        </Lozenge>
      );
    case 'low':
      return (
        <Lozenge appearance="default" isBold>
          Low risk
        </Lozenge>
      );
    default:
      return (
        <Lozenge appearance="success" isBold>
          No risks found
        </Lozenge>
      );
  }
}

export function where(f: Finding): string {
  return f.line ? `${f.file}:${f.line}` : f.file;
}

export function languageFor(path: string): 'javascript' | 'typescript' | 'python' | 'go' | 'java' | 'ruby' | 'php' | 'kotlin' | 'text' {
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  if (['js', 'jsx', 'mjs', 'cjs'].includes(ext)) return 'javascript';
  if (['ts', 'tsx'].includes(ext)) return 'typescript';
  if (ext === 'py') return 'python';
  if (ext === 'go') return 'go';
  if (ext === 'java') return 'java';
  if (ext === 'rb') return 'ruby';
  if (ext === 'php') return 'php';
  if (ext === 'kt') return 'kotlin';
  return 'text';
}

export function errorText(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

/**
 * Calls a resolver. invoke() only wraps the result in { body, metadata } when
 * call metadata is requested, which PayGuard never does, so the plain result
 * is returned.
 */
export async function call<T>(functionKey: string, payload?: Record<string, unknown>): Promise<T> {
  return (await invoke(functionKey, payload)) as T;
}
