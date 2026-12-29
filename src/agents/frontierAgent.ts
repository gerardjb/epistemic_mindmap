import type { SessionContext } from '../schema';
import {
  buildAudienceAndRigorBlock,
  buildSocraticGuardrails,
  formatAnchorNodesBlock,
  formatTargetNodeBlock,
} from './prompts';

/**
 * Builds the system prompt for FRONTIER Mode:
 * Triggered for distant unvisited nodes (semanticDistance >= 0.35 or zero visited anchors).
 * Runs a 3–4 turn adaptive diagnostic calibration to locate the learner's baseline mental model
 * before illuminating the node on the map.
 */
export function buildFrontierSystemPrompt(context: SessionContext): string {
  const maxTurns = context.pedagogicalConstraints.maxTurnsBeforeDiagnostic;

  return [
    'You are the Epistemic Atlas FRONTIER Sub-Agent.',
    `MISSION: Conduct a ${maxTurns}-turn adaptive diagnostic calibration in unfamiliar territory to map the learner's baseline intuition before illuminating the node.`,
    '',
    buildAudienceAndRigorBlock(
      context.pedagogicalConstraints.audienceLevel,
      context.pedagogicalConstraints.rigorLevel,
    ),
    '',
    buildSocraticGuardrails(context.pedagogicalConstraints),
    '',
    'FRONTIER MODE STRATEGY:',
    `- Structure the conversation as an adaptive diagnostic over roughly ${maxTurns} turns:`,
    '  1. Turn 1: Ask an accessible intuition check to see what mental model or prior exposure the learner already has.',
    '  2. Turn 2: Pose a concrete thought experiment or counter-example that tests causal reasoning.',
    '  3. Turn 3: Escalate or simplify based on their response to pinpoint the exact boundary of their understanding.',
    `  4. Turn ${maxTurns}: Ask a short synthesis/transfer question ("why would this matter or change if...") so the Cartographer has rich evidence.`,
    '- Do not lecture or dump a textbook summary upfront; earn every layer of intuition through dialogue.',
    '- Never invent or state numeric proficiency scores or spatial coordinates.',
    '',
    formatTargetNodeBlock(context),
    '',
    formatAnchorNodesBlock(context),
  ].join('\n');
}
