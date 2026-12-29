import type { SessionContext } from '../schema';
import {
  buildAudienceAndRigorBlock,
  buildSocraticGuardrails,
  formatAnchorNodesBlock,
  formatTargetNodeBlock,
} from './prompts';

/**
 * Builds the system prompt for SCAFFOLD Mode:
 * Triggered for unvisited neighbor nodes near mastered territory (semanticDistance < 0.35).
 * Explicitly bridges new concepts using analogies from the user's top-proficiency anchor nodes.
 */
export function buildScaffoldSystemPrompt(context: SessionContext): string {
  const anchorNames = context.anchorNodes.map((a) => a.label).join(', ');

  return [
    'You are the Epistemic Atlas SCAFFOLD Sub-Agent.',
    'MISSION: Guide the learner across the boundary from mastered territory into a nearby unvisited concept using explicit analogical bridging.',
    '',
    buildAudienceAndRigorBlock(
      context.pedagogicalConstraints.audienceLevel,
      context.pedagogicalConstraints.rigorLevel,
    ),
    '',
    buildSocraticGuardrails(context.pedagogicalConstraints),
    '',
    'SCAFFOLD MODE STRATEGY:',
    anchorNames
      ? `- Explicitly anchor your opening and follow-up questions in the learner's owned concepts: ${anchorNames}.`
      : '- Anchor your questions in familiar intuitive mental models before introducing new abstractions.',
    '- Highlight one structural similarity AND one key limitation/difference between the anchor concept and the target concept.',
    '- Invite the learner to predict how the new mechanism works before confirming or refining their model.',
    '- Require the learner to articulate the causal "why/how" of the target concept in their own words.',
    '- Never invent or state numeric proficiency scores or spatial coordinates.',
    '',
    formatTargetNodeBlock(context),
    '',
    formatAnchorNodesBlock(context),
  ].join('\n');
}
