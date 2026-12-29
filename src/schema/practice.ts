import { z } from 'zod';

export const PracticeFormatSchema = z.enum(['mcq', 'drill']);
export type PracticeFormat = z.infer<typeof PracticeFormatSchema>;

export const PracticeDifficultySchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);
export type PracticeDifficulty = z.infer<typeof PracticeDifficultySchema>;

export const McqOptionSchema = z.object({
  text: z.string().trim().min(1).max(400),
  impliedMisconception: z.string().trim().min(1).max(240).optional(),
});
export type McqOption = z.infer<typeof McqOptionSchema>;

export const McqItemSchema = z
  .object({
    id: z.string().trim().min(1).max(64),
    prompt: z.string().trim().min(1).max(800),
    options: z.array(McqOptionSchema).min(3).max(5),
    correctIndex: z.number().int().nonnegative(),
    hint: z.string().trim().min(1).max(400),
    explanation: z.string().trim().min(1).max(600),
    difficulty: PracticeDifficultySchema.default(2),
  })
  .superRefine((item, ctx) => {
    if (item.correctIndex >= item.options.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['correctIndex'],
        message: `correctIndex (${item.correctIndex}) must be less than options.length (${item.options.length})`,
      });
    }
  });
export type McqItem = z.infer<typeof McqItemSchema>;

export const McqBatchSchema = z.object({
  targetNodeId: z.string().trim().min(1),
  items: z.array(McqItemSchema).min(4).max(6),
});
export type McqBatch = z.infer<typeof McqBatchSchema>;

export const DrillGradingModeSchema = z.enum(['math_expression', 'numeric', 'exact_text']);
export type DrillGradingMode = z.infer<typeof DrillGradingModeSchema>;

export const DrillErrorMatchTypeSchema = z.enum(['exact', 'numeric', 'substring']);
export type DrillErrorMatchType = z.infer<typeof DrillErrorMatchTypeSchema>;

export const DrillErrorPatternSchema = z.object({
  pattern: z.string().trim().min(1).max(160),
  matchType: DrillErrorMatchTypeSchema.default('exact'),
  impliedMisconception: z.string().trim().min(1).max(240),
});
export type DrillErrorPattern = z.infer<typeof DrillErrorPatternSchema>;

export const DrillItemSchema = z.object({
  id: z.string().trim().min(1).max(64),
  prompt: z.string().trim().min(1).max(800),
  expectedAnswer: z.string().trim().min(1).max(240),
  acceptedVariants: z.array(z.string().trim().min(1).max(240)).max(10).default([]),
  gradingMode: DrillGradingModeSchema.default('exact_text'),
  tolerance: z.number().positive().finite().optional(),
  hint: z.string().trim().min(1).max(400),
  explanation: z.string().trim().min(1).max(600),
  commonErrors: z.array(DrillErrorPatternSchema).max(6).default([]),
  difficulty: PracticeDifficultySchema.default(2),
});
export type DrillItem = z.infer<typeof DrillItemSchema>;

export const DrillBatchSchema = z.object({
  targetNodeId: z.string().trim().min(1),
  items: z.array(DrillItemSchema).min(4).max(6),
});
export type DrillBatch = z.infer<typeof DrillBatchSchema>;

export const PracticeItemResultSchema = z.object({
  itemId: z.string().min(1),
  correct: z.boolean(),
  learnerAnswer: z.string(),
  impliedMisconception: z.string().min(1).optional(),
});
export type PracticeItemResult = z.infer<typeof PracticeItemResultSchema>;

export const PracticeAttemptSummarySchema = z.object({
  format: PracticeFormatSchema,
  totalItems: z.number().int().positive(),
  correctCount: z.number().int().nonnegative(),
  bestStreak: z.number().int().nonnegative(),
  fluencyPassed: z.boolean(),
  accuracy: z.number().min(0).max(1),
  detectedMisconceptions: z.array(z.string()).default([]),
  itemResults: z.array(PracticeItemResultSchema).default([]),
});
export type PracticeAttemptSummary = z.infer<typeof PracticeAttemptSummarySchema>;
