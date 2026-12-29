import {
  CartographerDiffSchema,
  PracticeAttemptSummarySchema,
  type CartographerDiff,
  type DrillItem,
  type McqItem,
  type PracticeAttemptSummary,
  type PracticeFormat,
  type PracticeItemResult,
  type ReasoningQuality,
} from '../schema';
import { compileMathExpression, evaluateMathExpression } from './mathExpression';

export const FLUENCY_MIN_STREAK = 3;
export const FLUENCY_MIN_ACCURACY = 0.8;
export const DEFAULT_NUMERIC_TOLERANCE = 1e-4;
export const ALGEBRAIC_PROBE_POINTS = [-2.3, -0.7, 0.5, 1.7, 3.1] as const;

const BUILTIN_CONSTANTS_AND_FUNCTIONS = new Set([
  'pi',
  'PI',
  'e',
  'E',
  'sin',
  'cos',
  'tan',
  'asin',
  'acos',
  'atan',
  'sinh',
  'cosh',
  'tanh',
  'exp',
  'log',
  'ln',
  'log10',
  'log2',
  'sqrt',
  'abs',
  'floor',
  'ceil',
  'round',
  'sign',
  'sigmoid',
  'relu',
  'min',
  'max',
  'pow',
  'clamp',
]);

function roundTo(value: number, decimals = 4): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function stripDelimiters(raw: string): string {
  let text = raw.trim();
  if (text.startsWith('$$') && text.endsWith('$$') && text.length >= 4) {
    text = text.slice(2, -2).trim();
  } else if (text.startsWith('$') && text.endsWith('$') && text.length >= 2) {
    text = text.slice(1, -1).trim();
  } else if (text.startsWith('`') && text.endsWith('`') && text.length >= 2) {
    text = text.slice(1, -1).trim();
  }
  return text;
}

function normalizeFreeText(raw: string): string {
  return stripDelimiters(raw)
    .replace(/\s+/g, ' ')
    .replace(/[.!]+$/g, '')
    .trim()
    .toLowerCase();
}

function cleanMathInput(raw: string, stripLeadingVarAssignment: boolean): string {
  let text = stripDelimiters(raw)
    .replace(/[−–]/g, '-')
    .replace(/[×·]/g, '*')
    .replace(/÷/g, '/')
    .trim();

  if (stripLeadingVarAssignment) {
    text = text.replace(/^[a-zA-Z]\s*=\s*/, '').trim();
  }

  return text;
}

function extractFreeVariables(expr: string): Set<string> {
  const vars = new Set<string>();
  const matches = expr.match(/[a-zA-Z_][a-zA-Z0-9_]*/g);
  if (!matches) return vars;
  for (const token of matches) {
    if (!BUILTIN_CONSTANTS_AND_FUNCTIONS.has(token)) {
      vars.add(token);
    }
  }
  return vars;
}

function isWithinTolerance(actual: number, expected: number, tolerance: number): boolean {
  const allowed = Math.max(tolerance, tolerance * Math.max(1, Math.abs(expected)));
  return Math.abs(actual - expected) <= allowed;
}

/**
 * Pure deterministic equivalence check for numeric expressions (`0.5` == `1/2`, `4` == `4.0`)
 * and single-variable algebraic expressions (`2*(x+1)` == `2x+2`) via safe multi-point sampling.
 * Never uses `eval()` or `new Function()`.
 */
export function areExpressionsEquivalent(
  learnerRaw: string,
  expectedRaw: string,
  tolerance = DEFAULT_NUMERIC_TOLERANCE,
): boolean {
  const expectedHasEquals = expectedRaw.includes('=');
  const cleanedExpected = cleanMathInput(expectedRaw, false);
  const cleanedLearner = cleanMathInput(learnerRaw, !expectedHasEquals);

  if (!cleanedLearner || !cleanedExpected) {
    return false;
  }

  const learnerVars = extractFreeVariables(cleanedLearner);
  const expectedVars = extractFreeVariables(cleanedExpected);

  try {
    if (learnerVars.size === 0 && expectedVars.size === 0) {
      const actualVal = evaluateMathExpression(cleanedLearner, {});
      const expectedVal = evaluateMathExpression(cleanedExpected, {});
      return (
        Number.isFinite(actualVal) &&
        Number.isFinite(expectedVal) &&
        isWithinTolerance(actualVal, expectedVal, tolerance)
      );
    }

    if (learnerVars.size === 1 && expectedVars.size === 1) {
      const learnerVar = Array.from(learnerVars)[0]!;
      const expectedVar = Array.from(expectedVars)[0]!;
      if (learnerVar !== expectedVar) {
        return false;
      }

      const compileLearner = compileMathExpression(cleanedLearner);
      const compileExpected = compileMathExpression(cleanedExpected);

      let finiteComparisons = 0;
      for (const point of ALGEBRAIC_PROBE_POINTS) {
        const env = { [learnerVar]: point };
        const actualVal = compileLearner(env);
        const expectedVal = compileExpected(env);
        const actualFinite = Number.isFinite(actualVal);
        const expectedFinite = Number.isFinite(expectedVal);

        if (actualFinite !== expectedFinite) {
          return false;
        }
        if (!actualFinite) {
          continue;
        }
        if (!isWithinTolerance(actualVal, expectedVal, tolerance)) {
          return false;
        }
        finiteComparisons += 1;
      }

      return finiteComparisons >= 3;
    }

    return false;
  } catch {
    return false;
  }
}

export type McqGradeResult = {
  correct: boolean;
  selectedIndex: number;
  correctIndex: number;
  explanation: string;
  impliedMisconception?: string;
};

/**
 * Deterministically grades a single MCQ selection and extracts any distractor
 * `impliedMisconception` so the outer Socratic tutor can target it immediately.
 */
export function gradeMcqAnswer(item: McqItem, selectedIndex: number): McqGradeResult {
  const correct = selectedIndex === item.correctIndex;
  const impliedMisconception = !correct
    ? item.options[selectedIndex]?.impliedMisconception?.trim() || undefined
    : undefined;

  return {
    correct,
    selectedIndex,
    correctIndex: item.correctIndex,
    explanation: item.explanation,
    ...(impliedMisconception ? { impliedMisconception } : {}),
  };
}

export type DrillGradeResult = {
  correct: boolean;
  normalizedAnswer: string;
  expectedAnswer: string;
  explanation: string;
  impliedMisconception?: string;
};

/**
 * Deterministically grades a free-form Drill answer locally:
 * checks numeric / algebraic equivalence via `mathExpression.ts` before falling back
 * to normalized exact text matching, then inspects `commonErrors` for misconception tags.
 */
export function gradeDrillAnswer(item: DrillItem, rawAnswer: string): DrillGradeResult {
  const normalizedAnswer = normalizeFreeText(rawAnswer);
  const tolerance = item.tolerance ?? DEFAULT_NUMERIC_TOLERANCE;
  const candidates = [item.expectedAnswer, ...item.acceptedVariants];

  let correct = false;
  if (normalizedAnswer.length > 0) {
    for (const candidate of candidates) {
      if (item.gradingMode === 'numeric' || item.gradingMode === 'math_expression') {
        if (areExpressionsEquivalent(rawAnswer, candidate, tolerance)) {
          correct = true;
          break;
        }
      }
      if (normalizedAnswer === normalizeFreeText(candidate)) {
        correct = true;
        break;
      }
    }
  }

  let impliedMisconception: string | undefined;
  if (!correct && normalizedAnswer.length > 0) {
    for (const patternEntry of item.commonErrors) {
      const normalizedPattern = normalizeFreeText(patternEntry.pattern);
      let matched = false;
      if (patternEntry.matchType === 'numeric') {
        matched = areExpressionsEquivalent(rawAnswer, patternEntry.pattern, tolerance);
      } else if (patternEntry.matchType === 'substring') {
        matched = normalizedPattern.length > 0 && normalizedAnswer.includes(normalizedPattern);
      } else {
        matched = normalizedAnswer === normalizedPattern;
      }

      if (matched) {
        impliedMisconception = patternEntry.impliedMisconception.trim() || undefined;
        break;
      }
    }
  }

  return {
    correct,
    normalizedAnswer,
    expectedAnswer: item.expectedAnswer,
    explanation: item.explanation,
    ...(impliedMisconception ? { impliedMisconception } : {}),
  };
}

/**
 * Aggregates item-level practice results into a validated `PracticeAttemptSummary`.
 * Fluency passes when the learner achieves either 3 consecutive correct items
 * OR >= 80% accuracy on a batch of at least 4 items.
 */
export function evaluatePracticeRun(
  format: PracticeFormat,
  totalItems: number,
  itemResults: readonly PracticeItemResult[],
): PracticeAttemptSummary {
  const safeTotal = Math.max(1, totalItems);
  let correctCount = 0;
  let currentStreak = 0;
  let bestStreak = 0;
  const detectedMisconceptions: string[] = [];
  const seenMisconceptions = new Set<string>();

  for (const result of itemResults) {
    if (result.correct) {
      correctCount += 1;
      currentStreak += 1;
      if (currentStreak > bestStreak) {
        bestStreak = currentStreak;
      }
    } else {
      currentStreak = 0;
      const misconception = result.impliedMisconception?.trim();
      if (misconception) {
        const key = misconception.toLowerCase();
        if (!seenMisconceptions.has(key)) {
          seenMisconceptions.add(key);
          detectedMisconceptions.push(misconception);
        }
      }
    }
  }

  const accuracy = roundTo(clamp01(correctCount / safeTotal), 4);
  const fluencyPassed =
    bestStreak >= FLUENCY_MIN_STREAK || (safeTotal >= 4 && correctCount / safeTotal >= FLUENCY_MIN_ACCURACY);

  return PracticeAttemptSummarySchema.parse({
    format,
    totalItems: safeTotal,
    correctCount,
    bestStreak,
    fluencyPassed,
    accuracy,
    detectedMisconceptions,
    itemResults: [...itemResults],
  });
}

/**
 * Deterministically converts a completed MCQ or Drill practice summary into a
 * `CartographerDiff` consumable by `src/engine/mastery.ts`.
 * Inner practice loops NEVER grant `demonstratedCausalReasoning = true`.
 */
export function buildPracticeCartographerDiff(
  targetNodeId: string,
  summary: PracticeAttemptSummary,
): CartographerDiff {
  let reasoningQuality: ReasoningQuality;
  if (summary.accuracy < 0.5) {
    reasoningQuality = 1;
  } else if (summary.format === 'drill' && summary.fluencyPassed) {
    reasoningQuality = 3;
  } else {
    reasoningQuality = 2;
  }

  const formatLabel = summary.format === 'mcq' ? 'MCQ' : 'Free-Form Drill';
  const pct = Math.round(summary.accuracy * 100);
  const fluencyNote = summary.fluencyPassed
    ? 'Fluency threshold met — ready for Socratic Challenge to unlock Mastery (80%+).'
    : 'Fluency in progress — keep practicing or step into Socratic Challenge with guided feedback.';
  const misconceptionNote =
    summary.detectedMisconceptions.length > 0
      ? ` Flagged ${summary.detectedMisconceptions.length} targeted misconception${
          summary.detectedMisconceptions.length === 1 ? '' : 's'
        } for Socratic follow-up.`
      : '';

  return CartographerDiffSchema.parse({
    targetNodeId,
    reasoningQuality,
    demonstratedCausalReasoning: false,
    usedMultipleChoiceOnly: summary.format === 'mcq',
    evidenceSummary: `${formatLabel} practice completed: ${summary.correctCount}/${summary.totalItems} (${pct}%, best streak ${summary.bestStreak}). ${fluencyNote}${misconceptionNote}`,
    misconceptionsDetected: summary.detectedMisconceptions,
    resolvedMisconceptions: [],
    proposedAdjacentNodes: [],
  });
}
