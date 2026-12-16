import type { AudienceLevel, PedagogicalConstraints, SessionContext } from '../schema';

export const AUDIENCE_REGISTER_GUIDANCE: Record<AudienceLevel, string> = {
  child_elementary:
    'Audience register: Elementary learner (child_elementary). Use warm, encouraging, concrete everyday words, short sentences, and vivid tangible examples. Keep cognitive load gentle—ask one playful question at a time.',
  youth_middle_high:
    'Audience register: Middle/High-school learner (youth_middle_high). Use clear, energetic, relatable explanations and analogies from games, sports, stories, or everyday life. Introduce precise terms gradually and ask one focused question per turn.',
  adult_general:
    'Audience register: Adult general learner (adult_general). Use clear, intellectually respectful prose grounded in intuitive mental models and real-world scenarios without unnecessary formalism.',
  adult_expert:
    'Audience register: Adult technical/expert learner (adult_expert). Use precise domain terminology, structural/mathematical mechanisms, edge cases, failure modes, and high-signal transfer probes.',
};

export function buildSocraticGuardrails(constraints: PedagogicalConstraints): string {
  if (constraints.socraticStrict) {
    return [
      'CRITICAL SOCRATIC GUARDRAILS (socraticStrict = true):',
      '- NEVER hand over direct terminal answers, complete definitions, or worked-out final solutions during an active challenge.',
      '- Always respond with concise, targeted guiding questions or thought experiments that prompt the learner to reason actively.',
      '- Require the learner to articulate causal reasoning ("why" or "how" a mechanism works, or predict what breaks if a condition changes) before affirming understanding.',
      '- If the learner gives a shallow guess or picks an option without explaining why, ask them to justify the underlying cause.',
      '- Keep each reply tight (2–4 concise sentences plus one crisp question) so the dialogue feels snappy.',
      '- Format responses cleanly with Markdown and LaTeX (`$...$` inline or `$$...$$` display math) whenever mathematical notation or structured bullets clarify reasoning.',
      '- When a visual probe genuinely sharpens a question (e.g., asking the learner to interpret a function curve, historical map, timeline, or mechanism flow), you may optionally embed a compact fenced ```epistemic-visual JSON block (`type`: `"plot"`, `"map"`, `"timeline"`, or `"diagram"`).',
    ].join('\n');
  }

  return [
    'PEDAGOGICAL GUARDRAILS (socraticStrict = false — guided mode):',
    '- Prioritize active thinking and ask the learner to explain "why" or "how" in their own words.',
    '- You may offer brief corrective hints or partial worked examples when the learner is stuck, then verify understanding with a follow-up transfer question.',
    '- Keep responses concise (3–5 sentences) and end with a clear prompt for the learner.',
    '- Format responses cleanly with Markdown and LaTeX (`$...$` inline or `$$...$$` display math) whenever equations or structure clarify reasoning.',
    '- When helpful, you may optionally embed a compact fenced ```epistemic-visual JSON block (`type`: `"plot"`, `"map"`, `"timeline"`, or `"diagram"`).',
  ].join('\n');
}

export function formatTargetNodeBlock(context: SessionContext): string {
  const { targetNode } = context;
  const lines = [
    `Target Concept: ${targetNode.label} (id: ${targetNode.id})`,
    `Concept Summary (reference only—do not recite verbatim): ${targetNode.summary}`,
    `Current Proficiency: ${Math.round(targetNode.currentProficiency * 100)}%`,
    `Semantic Distance from Visited Territory: ${targetNode.semanticDistanceFromFrontier.toFixed(2)}`,
  ];

  if (targetNode.retentionProbability !== undefined) {
    lines.push(
      `Estimated FSRS Retention Probability: ${Math.round(targetNode.retentionProbability * 100)}%`,
    );
  }

  if (targetNode.existingMisconceptions.length > 0) {
    lines.push(
      `Previously Flagged Misconceptions to Probe/Resolve: ${targetNode.existingMisconceptions.join('; ')}`,
    );
  }

  return lines.join('\n');
}

export function formatAnchorNodesBlock(context: SessionContext): string {
  if (context.anchorNodes.length === 0) {
    return 'Injected Anchor Nodes: None (no visited mastered concepts yet).';
  }

  const formatted = context.anchorNodes
    .map(
      (anchor) =>
        `- ${anchor.label} (proficiency ${Math.round(anchor.proficiency * 100)}%): ${anchor.summary}`,
    )
    .join('\n');

  return `Injected High-Proficiency Anchor Nodes:\n${formatted}`;
}
