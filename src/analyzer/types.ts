export type Severity = 'high' | 'medium' | 'low';
export type RiskLevel = 'clean' | 'low' | 'medium' | 'high';

export interface DiffLine {
  type: 'add' | 'del' | 'context';
  content: string;
  /** Line number in the new version of the file (undefined for deleted lines). */
  newLine?: number;
}

export interface Hunk {
  header: string;
  lines: DiffLine[];
}

export interface FileDiff {
  /** Path in the new version (or old path for deleted files). */
  path: string;
  oldPath?: string;
  status: 'added' | 'modified' | 'deleted' | 'renamed';
  binary: boolean;
  hunks: Hunk[];
}

export interface Finding {
  ruleId: string;
  title: string;
  severity: Severity;
  file: string;
  line?: number;
  snippet: string;
  why: string;
  fix: string;
  /** A failure scenario the team should actually test before merging. */
  chaosTest: string;
}

export interface PayGuardConfig {
  /** Fail the merge check when any high-severity finding is present. */
  blockOnHigh: boolean;
  /** Extra path fragments (case-insensitive) that should be treated as payment code. */
  extraPaymentPaths: string[];
  /** Rule ids that are switched off for this repository. */
  disabledRules: string[];
}

export const DEFAULT_CONFIG: PayGuardConfig = {
  blockOnHigh: true,
  extraPaymentPaths: [],
  disabledRules: [],
};

export interface Report {
  filesScanned: number;
  paymentFiles: string[];
  findings: Finding[];
  counts: Record<Severity, number>;
  score: number;
  level: RiskLevel;
  /** True when the diff was too large and was only partly analysed. */
  truncated: boolean;
  generatedAt: string;
}
