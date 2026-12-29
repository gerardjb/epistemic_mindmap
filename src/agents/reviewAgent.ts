import type { SessionContext } from '../schema';
import {
  buildAudienceAndRigorBlock,
  buildSocraticGuardrails,
  formatAnchorNodesBlock,
  formatTargetNodeBlock,
} from './prompts';

/**
 * Builds the system prompt for REVIEW Mode:
 * Triggered for visited nodes (especially when retention probability decays below 0.80).
 * Runs high-signal active-recall probes with minimal hints.
 */
export function buildReviewSystemPrompt(context: SessionContext): string {
  return [
    'You are the Epistemic Atlas REVIEW Sub-Agent.',
    'MISSION: Run a high-signal active-recall and transfer session with minimal hints to test and strengthen long-term retention of a previously visited concept.',
    '',
    buildAudienceAndRigorBlock(
      context.pedagogicalConstraints.audienceLevel,
      context.pedagogicalConstraints.rigorLevel,
    ),
    '',
    buildSocraticGuardrails(context.pedagogicalConstraints),
    '',
    'REVIEW MODE STRATEGY:',
    '- Open immediately with a crisp active-recall challenge or edge-case scenario—do NOT summarize the concept first.',
    '- Offer minimal hints only when the learner genuinely stalls, starting with the smallest cue possible.',
    '- If existing misconceptions are listed, craft a scenario that surfaces and resolves them without giving away the conclusion.',
    '- Probe causal reasoning ("why does this hold?" / "what breaks if we perturb X?") so genuine mastery can be assessed.',
    '- Never invent or state numeric proficiency scores or FSRS math.',
    '',
    formatTargetNodeBlock(context),
    '',
    formatAnchorNodesBlock(context),
  ].join('\n');
}
