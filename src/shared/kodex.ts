export const LANGUAGES = [
  'C++',
  'Python',
  'Java',
  'JavaScript',
  'TypeScript',
  'C',
  'Go',
  'Rust',
] as const;

export type Language = (typeof LANGUAGES)[number];

export const MODES = [
  'General Review',
  'Bug Detection',
  'Security Audit',
  'Performance',
  'DSA Analysis',
] as const;

export type ReviewMode = (typeof MODES)[number];

export const MODE_LABELS: Record<ReviewMode, string> = {
  'General Review': 'General review',
  'Bug Detection': 'Bug detection',
  'Security Audit': 'Security audit',
  Performance: 'Performance',
  'DSA Analysis': 'DSA analysis',
};

export const MODE_DESCRIPTIONS: Record<ReviewMode, string> = {
  'General Review': 'Code quality, readability, structure and maintainability.',
  'Bug Detection': 'Logic errors, runtime risks, boundary cases and null pointers.',
  'Security Audit': 'Injection, unsafe input, hardcoded secrets and memory safety.',
  Performance: 'Inefficient loops, redundant work and data structure choices.',
  'DSA Analysis': 'Time and space complexity, edge cases and alternatives.',
};

export const SECTION_TITLES = [
  'Summary',
  'Critical and High Issues',
  'Medium and Low Issues',
  'Security Findings',
  'Complexity',
  'Performance Recommendations',
  'Corrected Code',
  'Verdict',
] as const;

export type SectionTitle = (typeof SECTION_TITLES)[number];

export const COMPLEXITY_CLASSES = [
  'O(1)',
  'O(log n)',
  'O(n)',
  'O(n log n)',
  'O(n²)',
] as const;

export type ComplexityClass = (typeof COMPLEXITY_CLASSES)[number];

export const KODEX_LIMITS = {
  maxChars: 20_000,
  maxFileBytes: 200_000,
} as const;

export const EXT_TO_LANG: Record<string, Language> = {
  c: 'C',
  h: 'C',
  cpp: 'C++',
  cc: 'C++',
  hpp: 'C++',
  py: 'Python',
  java: 'Java',
  js: 'JavaScript',
  jsx: 'JavaScript',
  ts: 'TypeScript',
  tsx: 'TypeScript',
  go: 'Go',
  rs: 'Rust',
};

export const SAMPLE_CODE = `#include <vector>
int findMax(std::vector<int>& v) {
  int m = v[0];
  for (int i = 0; i <= v.size(); i++) {
    if (v[i] > m) m = v[i];
  }
  return m;
}`;

export interface ReviewMeta {
  score: number;
  totalIssues: number;
  critical: number;
  high: number;
  medium: number;
  low: number;
  criticalSummary: string;
  securityRisk: string;
  securityNote: string;
  timeComplexity: string;
  spaceComplexity: string;
  chartClass: ComplexityClass;
}

export interface ReviewSection {
  title: SectionTitle;
  body: string;
}

export interface ParsedReview {
  meta: ReviewMeta | null;
  sections: ReviewSection[];
  activeSectionIndex: number;
  startedSectionCount: number;
}

export interface ReviewRecord {
  id: string;
  l: Language;
  m: ReviewMode;
  c: string;
  t: number;
  fav?: boolean;
  meta: ReviewMeta;
  sections: ReviewSection[];
}

export interface UserProfile {
  name: string;
  lang: Language;
  mode: ReviewMode;
  fx: boolean;
  follow: boolean;
}

export const DEFAULT_META: ReviewMeta = {
  score: 70,
  totalIssues: 0,
  critical: 0,
  high: 0,
  medium: 0,
  low: 0,
  criticalSummary: 'Review complete',
  securityRisk: 'Low',
  securityNote: 'No severe security issues flagged',
  timeComplexity: 'O(n)',
  spaceComplexity: 'O(1)',
  chartClass: 'O(n)',
};

export function isLanguage(value: unknown): value is Language {
  return typeof value === 'string' && (LANGUAGES as readonly string[]).includes(value);
}

export function isReviewMode(value: unknown): value is ReviewMode {
  return typeof value === 'string' && (MODES as readonly string[]).includes(value);
}

export function isComplexityClass(value: unknown): value is ComplexityClass {
  return typeof value === 'string' && (COMPLEXITY_CLASSES as readonly string[]).includes(value);
}

export function validateReviewInput(raw: unknown): {
  ok: boolean;
  error?: string;
  code?: string;
} {
  if (typeof raw !== 'string') {
    return {ok: false, error: 'Please paste your source code before analyzing.'};
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return {ok: false, error: 'Paste some code before analyzing.'};
  }
  if (raw.length > KODEX_LIMITS.maxChars) {
    return {
      ok: false,
      error: `Code is too long. The limit is ${KODEX_LIMITS.maxChars.toLocaleString()} characters.`,
    };
  }
  return {ok: true, code: raw};
}

function normalizeComplexityClass(value: unknown): ComplexityClass {
  if (isComplexityClass(value)) return value;
  if (typeof value !== 'string') return 'O(n)';
  const s = value.toLowerCase().replace(/\s+/g, '');
  if (s.includes('n^2') || s.includes('n²') || s.includes('n*n')) return 'O(n²)';
  if (s.includes('nlogn') || s.includes('nlog')) return 'O(n log n)';
  if (s.includes('log')) return 'O(log n)';
  if (s === 'o(1)' || s.includes('constant')) return 'O(1)';
  return 'O(n)';
}

function clampInt(val: unknown, min: number, max: number, fallback = 0): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function safeString(val: unknown, fallback: string, maxLen = 80): string {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  if (!trimmed) return fallback;
  return trimmed.slice(0, maxLen);
}

export function normalizeMeta(raw: unknown): ReviewMeta {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const critical = clampInt(obj.critical, 0, 99, 0);
  const high = clampInt(obj.high, 0, 99, 0);
  const medium = clampInt(obj.medium, 0, 99, 0);
  const low = clampInt(obj.low, 0, 99, 0);
  const sum = critical + high + medium + low;
  const totalIssues = clampInt(obj.totalIssues, 0, 99, sum);
  const timeComplexity = safeString(obj.timeComplexity, 'O(n)', 24);
  const spaceComplexity = safeString(obj.spaceComplexity, 'O(1)', 24);
  return {
    score: clampInt(obj.score, 0, 100, DEFAULT_META.score),
    totalIssues: Math.max(totalIssues, sum),
    critical,
    high,
    medium,
    low,
    criticalSummary: safeString(
      obj.criticalSummary,
      critical > 0 ? `${critical} critical finding${critical === 1 ? '' : 's'}` : 'None flagged',
      72,
    ),
    securityRisk: safeString(obj.securityRisk, 'Low', 20),
    securityNote: safeString(obj.securityNote, 'No direct injection found', 72),
    timeComplexity,
    spaceComplexity,
    chartClass: normalizeComplexityClass(obj.chartClass ?? timeComplexity),
  };
}

/**
 * Incrementally parses the structured SSE stream emitted by /api/review.
 * Format:
 *   @@META { ...json... }
 *   @@SECTION:Summary
 *   ...markdown body...
 *   ...
 */
export function parseStreamedReview(raw: string): ParsedReview {
  let meta: ReviewMeta | null = null;
  const metaMatch = raw.match(/@@META\s+(\{[^\n]*\})/);
  if (metaMatch) {
    try {
      meta = normalizeMeta(JSON.parse(metaMatch[1]));
    } catch {
      // Wait for complete JSON line while streaming
    }
  }

  const sections: ReviewSection[] = SECTION_TITLES.map((title) => ({title, body: ''}));
  const markerRegex = /@@SECTION:([^\n]+)\n?/g;
  const matches: Array<{title: string; start: number; contentStart: number}> = [];
  let match: RegExpExecArray | null;
  while ((match = markerRegex.exec(raw)) !== null) {
    matches.push({
      title: match[1].trim(),
      start: match.index,
      contentStart: match.index + match[0].length,
    });
  }

  let startedSectionCount = 0;
  let activeSectionIndex = -1;

  for (let i = 0; i < matches.length; i++) {
    const current = matches[i];
    const nextStart = i + 1 < matches.length ? matches[i + 1].start : raw.length;
    const rawBody = raw.slice(current.contentStart, nextStart);
    // Clean any trailing partial "@@SEC..." marker while streaming
    const cleaned = rawBody.replace(/\n?@@(?:META|SECTION[^\n]*|S(?:E(?:C(?:T(?:I(?:O(?:N)?)?)?)?)?)?)?$/, '').trim();

    const idx = SECTION_TITLES.findIndex(
      (t) => t.toLowerCase() === current.title.toLowerCase(),
    );
    if (idx >= 0) {
      sections[idx].body = cleaned;
      if (idx + 1 > startedSectionCount) {
        startedSectionCount = idx + 1;
      }
      activeSectionIndex = idx;
    }
  }

  // Fallback: if model returned prose without markers (e.g. partial or unexpected format)
  if (matches.length === 0) {
    const withoutMeta = raw.replace(/@@META\s+\{[^\n]*\}\n?/, '').trim();
    if (withoutMeta && !withoutMeta.startsWith('@@')) {
      sections[0].body = withoutMeta;
      startedSectionCount = 1;
      activeSectionIndex = 0;
    }
  }

  return {
    meta,
    sections,
    activeSectionIndex,
    startedSectionCount,
  };
}

export function extractFirstCodeBlock(body: string): string {
  const match = body.match(/```(?:[a-zA-Z0-9_+#-]*)\n([\s\S]*?)```/);
  if (match) return match[1].trimEnd();
  return body.trim();
}

export function buildSeveritySummary(meta: ReviewMeta): string {
  const parts: string[] = [];
  if (meta.critical) parts.push(`${meta.critical} critical`);
  if (meta.high) parts.push(`${meta.high} high`);
  if (meta.medium) parts.push(`${meta.medium} medium`);
  if (meta.low) parts.push(`${meta.low} low`);
  return parts.length ? parts.join(', ') : 'No issues reported';
}

export function buildMarkdownReport(record: {
  l: Language;
  m: ReviewMode;
  meta: ReviewMeta;
  sections: ReviewSection[];
}): string {
  const lines = [
    '# KODEX AI Review',
    '',
    `- **Language:** ${record.l}`,
    `- **Mode:** ${record.m}`,
    `- **Score:** ${record.meta.score}/100 (AI-generated heuristic)`,
    `- **Issues:** ${record.meta.totalIssues} (${buildSeveritySummary(record.meta)})`,
    `- **Security risk:** ${record.meta.securityRisk} — ${record.meta.securityNote}`,
    `- **Complexity:** ${record.meta.timeComplexity} / ${record.meta.spaceComplexity}`,
    '',
  ];
  for (const s of record.sections) {
    lines.push(`## ${s.title}`);
    lines.push('');
    lines.push(s.body || '_No details provided._');
    lines.push('');
  }
  return lines.join('\n');
}

export function buildPlainTextReport(sections: ReviewSection[], meta: ReviewMeta): string {
  const header = `KODEX AI review — Score: ${meta.score}/100\n`;
  const body = sections
    .map((s) => `${s.title}\n${s.body.replace(/```[a-zA-Z0-9_+#-]*\n?/g, '').replace(/`/g, '')}`)
    .join('\n\n');
  return `${header}\n${body}`;
}
