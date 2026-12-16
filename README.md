# Epistemic Atlas

A local-first, zero-backend spatial knowledge acquisition engine that maps demonstrated proficiency across a force-directed knowledge cloud, projects semantic distance locally using 384-dim MiniLM embeddings inside a Web Worker, and launches topology-aware Socratic sub-agents (`REVIEW`, `SCAFFOLD`, and `FRONTIER`) with deterministic mastery & FSRS retention tracking.

## Key Features

- **Zero-Backend / Local-First:** All profiles, knowledge graphs, cached 384-dim embeddings, and session transcripts live in browser **IndexedDB** (via `Dexie.js`), namespaced per `profileId` for shared devices (e.g., Adult Technical, Kids, Guest).
- **Portable `.json` Cartridges:** Export or import any knowledge graph as a human-inspectable, schema-versioned `.json` cartridge. 384-dim `embedding` vectors are stripped on export by default and recomputed lazily in the Web Worker on import; API keys are never exported.
- **Off-Main-Thread Local Semantic Projection:** Runs quantized `Xenova/all-MiniLM-L6-v2` inside `src/engine/embedder.worker.ts` to compute the proficiency-weighted visited center of mass and normalized cosine distances for any starter or free-form explored topic.
- **Multi-Provider BYOK + Offline Mock Mode:** Direct browser inference via Vercel AI SDK (`ai`) for **Google Gemini**, **OpenRouter**, **OpenAI**, **Anthropic Claude** (with `anthropic-dangerous-direct-browser-access: true`), plus a built-in free **Mock** mode for offline exploration and automated tests. Includes live `/models` discovery in Provider Settings; API keys are stored exclusively in `localStorage`.
- **Deterministic Mastery Engine vs. Stochastic Socratic Agents:**
  - `src/engine/` computes FSRS retention curves, mastery gating (proficiency cannot cross `0.80` without free-text causal reasoning), semantic distances, and graph updates deterministically.
  - `src/agents/` streams Socratic dialogue (`REVIEW`, `SCAFFOLD`, `FRONTIER`) calibrated to `audienceLevel` and `socraticStrict`, while `cartographer.ts` emits Zod-validated discrete rubric signals (`reasoningQuality: 1 | 2 | 3 | 4`, misconceptions, and proposed adjacent frontier nodes).
- **Light & Dark Theme Canvas:** Interactive `react-force-graph-2d` canvas with solid proficiency rings, amber decayed-retention halos, dashed scaffold/frontier ghost nodes, and camera-stable live updates on session completion.

## Development

```bash
npm install
npm run dev
```

## Verification

```bash
npm run typecheck   # TypeScript strict checks (tsc --noEmit)
npm test            # Vitest deterministic engine, schema, storage, agent, and end-to-end Mock flow tests
npm run build       # Production Vite bundle (including ES Web Worker)
```

## Architecture Boundaries

See [AGENTS.md](./AGENTS.md) for module import boundaries (`schema/`, `engine/`, `agents/`, `storage/`, `services/`, `components/`) and pedagogical guardrails, and [epistemic_atlas_blueprint.md](./epistemic_atlas_blueprint.md) for the product vision.
