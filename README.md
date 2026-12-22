# Epistemic Atlas

A local-first, zero-backend spatial knowledge acquisition engine that maps demonstrated proficiency across interactive force-directed knowledge clouds, projects semantic distance locally using 384-dim MiniLM embeddings inside a Web Worker, pairs expository primers with offline interactive visuals, and launches topology-aware Socratic sub-agents (`REVIEW`, `SCAFFOLD`, and `FRONTIER`) backed by deterministic mastery & FSRS retention math.

**Live Web App:** `https://gerardjb.github.io/epistemic_mindmap/` (`master`), with parallel preview deployments at `/dev/` and `/alpha1/`.

## Key Features

### Spatial Mastery & Local Semantic Projection
- **Zero-Backend / Local-First:** All profiles, knowledge spaces, explicit cross-space links, cached 384-dim embeddings, cached primers, and session transcripts live in browser **IndexedDB** (`Dexie.js`), namespaced per `profileId` for shared devices (e.g., Adult Technical, Kids, Guest).
- **Off-Main-Thread Embeddings:** Runs quantized `Xenova/all-MiniLM-L6-v2` inside `src/engine/embedder.worker.ts` to compute the proficiency-weighted visited center of mass, normalized cosine distances, and semantic domain-fit checks.
- **Interactive Canvas & Themes:** `react-force-graph-2d` canvas with Light/Dark theme palettes, solid proficiency rings (`VISITED`), amber decayed-retention halos (`< 0.80`), dashed translucent `UNVISITED` frontier nodes, camera-stable live updates on session completion, and responsive mobile controls.

### Learn Mode (Expository Primers) & Socratic Challenge Mode
- **Interactive Expository Primers (`PrimerDrawer`):** Single-pass streaming Markdown + KaTeX math lessons anchored to concepts the learner already owns, without granting unearned mastery credit. Supports learner-steered follow-up questions and offline `epistemic-visual` blocks:
  - **Parametric Plots** with live interactive parameter sliders
  - **Offline Vector Maps** (Natural Earth TopoJSON via `d3-geo`, markers & routes, zero tile servers)
  - **Concept Flow Diagrams** and **Historical Timelines**
- **Topology-Aware Socratic Tutors (`ChallengeDrawer`):**
  - `REVIEW` (active recall for decayed nodes), `SCAFFOLD` (analogical bridging from mastered `anchor_nodes`), and `FRONTIER` (adaptive 3–4 turn baseline calibration) — all calibrated to `audienceLevel` (`child_elementary`, `youth_middle_high`, `adult_general`, `adult_expert`) and `socraticStrict`.
  - **Deterministic Mastery Engine (`src/engine/`):** `cartographer.ts` emits Zod-validated discrete rubric signals (`reasoningQuality: 1 | 2 | 3 | 4`, misconceptions, proposed neighbors), while `mastery.ts` deterministically updates FSRS stability and enforces the **Mastery Gate** (proficiency cannot cross `0.80` without free-text causal reasoning).
  - **Voice Input (STT):** Optional microphone dictation in Challenge and Primer drawers via the browser Web Speech API.

### Outward Growth, Inward Remediation & Cross-Space Navigation
- **On-the-Fly Knowledge Spaces:** Spin up a brand-new 100% naive (`UNVISITED`) Knowledge Space cartridge for any arbitrary topic and audience register (`CreateSpaceModal`).
- **Semantic Domain-Fit Nudge (`Explore Related`):** Typing a distant topic into the Explore bar computes local cosine fit against the active map and nudges the learner to create a dedicated Knowledge Space when the topic doesn't fit cleanly.
- **Stepping-Stone Bridges & Inward Remediation:** Spawn intermediate bridge concepts between a mastered anchor and a distant frontier node, or request an **inward prerequisite staircase** / linked **Foundations Space** directly from `PrimerDrawer` or post-evaluation `ChallengeDrawer`.
- **Cross-Space Linkage & Constellation View:** Switch spaces via `SpaceSwitcher`, navigate back via the Return Breadcrumb bar, inspect all spaces and explicit links on the **All Spaces Constellation** canvas (`SpaceConstellation`), optionally borrow mastered anchors across linked prerequisite/foundations spaces, and rename or remove spaces safely.
- **Portable `.json` Cartridges & Full-Profile Backups:** Export/import individual `.json` cartridges or complete `.profile.json` backups (all spaces, links, sessions, and primers). Embeddings are stripped on export and recomputed lazily in the Web Worker on import; API keys are never exported.

### Multi-Provider BYOK & Task-Tiered Auto Routing
- Direct browser inference via the Vercel AI SDK (`ai`) for **Google Gemini**, **OpenAI**, **Anthropic Claude** (`anthropic-dangerous-direct-browser-access: true`), **OpenRouter**, plus a built-in free offline **Mock** provider.
- **Task-Tiered Auto Routing (`src/agents/router.ts`):** Automatically maps workloads (`tutor_chat` / `primer_exposition` / `bridge_generation`, `structured_eval` / `curriculum_design`, and `fast_decision` visual-intent gating) to the highest-version matching models discovered on the user's key, with automatic 429/404/503 step-down fallbacks and live routed-model pills in drawers:
  - **Google Gemini:** `gemini-4-hydrogen` / `gemini-helium` / `gemini-decision-2` (or newest `flash` / `pro` / `flash-lite`) with task-aware `thinkingConfig` levels/budgets.
  - **OpenAI:** Newest `terra` (`gpt-6.2-terra`, `medium` for deep eval/curriculum, `low` for chat/primers/bridges) + newest `luna` (`gpt-6.1-luna`, `low` for lite/intent gates), falling back to `gpt-5.x` / `gpt-4.1`, with automatic `temperature` gating on reasoning models.
  - **Anthropic Claude:** Newest Sonnet (`claude-sonnet-5-6`, `medium`/`low`) + newest Haiku (`claude-haiku-5-6`, `low`) with ephemeral prompt caching and Claude 5.x effort/sampling guards.
  - **OpenRouter:** Routes cleanly via `openrouter/free` with scoped low reasoning effort on reasoning models.
- API keys reside exclusively in browser `localStorage` and are never written to IndexedDB or exports.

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

## Multi-Branch Static Builds (GitHub Pages)

GitHub Actions (`.github/workflows/deploy.yml`) builds and publishes isolated static bundles per branch using Vite env vars so separate environments never collide in browser IndexedDB:

```bash
# Production root (master)
VITE_BASE_PATH="/epistemic_mindmap/" npm run build

# Preview branch (dev)
VITE_BASE_PATH="/epistemic_mindmap/dev/" VITE_DB_NAME="epistemic-atlas-dev" npm run build
```

## Architecture Boundaries

See [AGENTS.md](./AGENTS.md) for strict module import boundaries (`schema/`, `engine/`, `agents/`, `storage/`, `services/`, `components/`), provider/routing invariants, and pedagogical guardrails, and [epistemic_atlas_blueprint.md](./epistemic_atlas_blueprint.md) for the original kickoff vision.
