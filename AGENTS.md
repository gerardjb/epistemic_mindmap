# AGENTS.md — Epistemic Atlas Architectural & Engineering Invariants

This repository implements **Epistemic Atlas**, a local-first, zero-backend spatial knowledge acquisition engine (see [README.md](./README.md) for current shipped capabilities and [epistemic_atlas_blueprint.md](./epistemic_atlas_blueprint.md) for the original product vision). Any coding agent operating in this workspace MUST strictly adhere to the architectural invariants, boundaries, and verification rules defined below.

---

## 1. Core Architectural Invariants (Non-Negotiable)

1. **Zero-Backend / Local-First Mandate:**
   * **DO NOT** introduce a custom backend server (no Express, Fastify, Python/FastAPI, Docker, edge proxies, or external vector databases).
   * The Vite + React + TypeScript app lives directly in the **repository root** (do not nest a subfolder like `epistemic-atlas/`).
   * All persistence MUST run inside the browser using **IndexedDB (via `Dexie.js`)** namespaced by `profileId` to support multi-user local profiles (e.g., adult vs. kid profiles on shared devices). Parallel branch deployments isolate their databases via `VITE_DB_NAME` and base paths via `VITE_BASE_PATH`.
   * LLM calls use **multi-provider Bring-Your-Own-Key (BYOK)** directly from the client via the Vercel AI SDK (`ai`):
     * First-class browser-compatible providers: **Google Gemini** (`@ai-sdk/google`), **OpenRouter**, **OpenAI** (`@ai-sdk/openai`), and **Anthropic** (`@ai-sdk/anthropic` with `anthropic-dangerous-direct-browser-access: true`).
     * A built-in **Mock provider** (`provider: "mock"`) MUST always remain available for free, offline exploration and automated testing without any API key.
     * API keys MUST reside exclusively in `localStorage` and MUST NEVER be serialized into exported `.json` knowledge cartridges, `.profile.json` backups, diagnostic snapshots, or IndexedDB stores.

2. **Cartridge & Profile Portability, Schema Versioning & Embedding Stripping:**
   * Any knowledge graph MUST be exportable/importable as a standalone, human-inspectable `.json` cartridge, and any full learner profile (spaces, `spaceLinks`, sessions, primers) as a portable `.profile.json` backup.
   * The root graph schema MUST include `schemaVersion: number` (starting at `1`). Any schema modification requires a backward-compatible migration function in `src/schema/migrations.ts`.
   * **Embeddings (`embedding?: number[]`) are optional in the schema:** cache 384-dim vectors in IndexedDB for instant startup, but **omit `embedding` arrays from exported `.json` cartridges and `.profile.json` backups by default** so exported files stay tiny, readable, and embedding-model-agnostic. On import, the Web Worker lazily recomputes missing embeddings with progress feedback.

3. **Strict Separation of Deterministic Math vs. Stochastic LLM Output:**
   * **Deterministic (`src/engine/`):** Cosine similarity, semantic distance normalization, domain-fit assessment, visited center-of-mass projection, constellation clustering (`constellation.ts`), force-directed link tension (`topology.ts`), safe math expression sampling (`mathExpression.ts`), and FSRS/Bayesian proficiency decay (`mastery.ts`) MUST be pure TypeScript functions. **LLMs are forbidden from directly calculating or inventing numeric proficiency scores or spatial coordinates.**
   * **Stochastic (`src/agents/`):**
     * **Live Socratic tutors** (`reviewAgent`, `scaffoldAgent`, `frontierAgent` via `tutor.ts`) and **Expository Primers** (`primerAgent.ts`) stream natural prose (`streamText`) for snappy multi-turn dialogue and inline `epistemic-visual` blocks.
     * Structured Zod-validated agents (`cartographer.ts`, `bridgeAgent.ts`, `cartridgeAgent.ts`, `remediationAgent.ts`) emit discrete, typed rubric signals or naive concept drafts with automatic raw-JSON extraction fallback for non-strict models.
     * `src/engine/mastery.ts` ingests Cartographer signals deterministically to compute proficiency and retention updates.

4. **Graph & Knowledge Space Growth Pathways:**
   * **Starter Cartridges (`src/data/starter-seeds.json`):** Curated initial graphs spanning adult technical domains and kid-friendly science/history domains.
   * **On-the-Fly Knowledge Spaces (`cartridgeAgent.ts`):** User-directed creation of 100% naive (`UNVISITED`) Knowledge Spaces for arbitrary subjects and registers.
   * **Cartographer-Proposed Neighbors & Stepping-Stone Bridges (`bridgeAgent.ts`):** Adjacent candidate concepts after sessions and intermediate stepping-stone paths spanning mastered anchors to distant frontier nodes.
   * **Free-Form "Explore Related" Bar:** Embeds arbitrary queries locally in the Web Worker, checks semantic domain fit (`assessTopicFitInGraph`) to nudge distal topics into a new Knowledge Space, or places related concepts on the active map routed to `SCAFFOLD` or `FRONTIER`.
   * **Inward Prerequisite Remediation (`remediationAgent.ts`):** Generates inward prerequisite staircases inside the active map or spawns an explicitly linked Foundations Space (`SpaceLink`) tailored to misconceptions or primer questions.

5. **Task-Tiered Model Routing & Provider Guardrails (`src/agents/router.ts`, `src/agents/provider.ts`):**
   * `router.ts` maps `AgentTaskRole` workloads onto `deep`, `balanced`, and `lite` tiers, ranks discovered catalog matches by **highest semantic version descending** (preferring stable/canonical slugs over `-preview` or dated revisions), and executes automatic step-down fallback (`withModelFallback`) on 429/404/503 errors.
   * `buildProviderOptions` and `supportsCustomTemperature` enforce provider-specific thinking/effort/caching rules:
     * **Google:** `thinkingLevel` (`low`/`minimal`) on Gemini 3.x/4.x/Hydrogen/Helium and positive `thinkingBudget` on Gemini 2.5 (never `thinkingBudget: 0` on Pro or `3.5-flash-lite`).
     * **OpenAI:** `reasoningEffort` (`medium` for deep eval/curriculum, `low` for chat/primers/lite) and `temperature` omitted on reasoning models (`gpt-5*`, `gpt-6*`, `o1`/`o3`/`o4*`).
     * **Anthropic:** Ephemeral prompt caching (`cacheControl: { type: 'ephemeral' }`) on multi-turn/eval workloads, adaptive `effort` on Claude 5.x/4.6+, and `temperature` omitted on Claude 5.x+ (`sampling: false`).
     * **OpenRouter:** Scoped `reasoning.effort: 'low'` on reasoning models only.

---

## 2. Directory Boundaries & Ownership

Agents MUST respect strict import boundaries across modules:

```text
src/
├── schema/       # Zod schemas FIRST. All TS types MUST be derived via `z.infer<>`.
│                 # Includes `graph.ts`, `session.ts`, `provider.ts`, `primer.ts`, `cartridge.ts`,
│                 # `remediation.ts`, `spaceLink.ts`, `backup.ts`, and `migrations.ts`.
│                 # Imports allowed: `zod` only.
├── engine/       # Pure math, FSRS state transitions, topology & constellation math,
│                 # safe math expression evaluator, and Web Workers.
│                 # Imports allowed: `src/schema/`, `@huggingface/transformers` (worker only).
│                 # FORBIDDEN: React, UI components, IndexedDB, or LLM SDK imports.
├── agents/       # Vercel AI SDK (`streamText`, structured Zod output), multi-provider adapter,
│                 # task-tiered router (`router.ts`), live model discovery (`models.ts`),
│                 # and sub-agent prompt builders (`tutor`, `primerAgent`, `cartographer`,
│                 # `bridgeAgent`, `cartridgeAgent`, `remediationAgent`).
│                 # Imports allowed: `src/schema/`, `ai`, `@ai-sdk/*`.
│                 # FORBIDDEN: Direct IndexedDB mutations, engine math, or DOM/Canvas access.
├── storage/      # Dexie.js IndexedDB persistence (`db.ts`), profile switching, localStorage
│                 # BYOK key store (`byok.ts`), and stripped JSON cartridge/backup export (`cartridge.ts`).
│                 # Imports allowed: `src/schema/`, `dexie`.
├── services/     # Thin orchestration layer & React hooks (`useAtlasState`, `useProviderSettings`,
│                 # `useChallengeSession`, `usePrimer`, `useRemediation`, `useVoiceMode`,
│                 # `embedderClient`, `diagnostics`, `theme`) coordinating `storage/`, `engine/`,
│                 # and `agents/`. Exposes clean typed state and actions to `components/`.
├── data/         # Static starter cartridges (`starter-seeds.json`).
└── components/   # Presentational React UI (Tailwind CSS), `react-force-graph-2d` canvases
                  # (`KnowledgeCloud`, `SpaceConstellation`), drawers (`ChallengeDrawer`,
                  # `PrimerDrawer`), offline `epistemic-visual` renderers, and modals.
                  # Consumes `src/services/` and `src/schema/`.
                  # FORBIDDEN: Raw LLM prompt strings, direct Dexie calls, embedding math,
                  # or FSRS formulas.
```

---

## 3. Web Worker, Canvas & Styling Rules

* **Off-Main-Thread Inference:** `@huggingface/transformers` and cosine-similarity matrix computations MUST execute exclusively inside `src/engine/embedder.worker.ts` using typed `postMessage` request/response contracts (including model-download/embedding progress events). Never import `@huggingface/transformers` on the main UI thread.
* **Singleton Model Lifecycle:** Use quantized `Xenova/all-MiniLM-L6-v2` (384-dim embeddings). Cache the pipeline instance inside the Web Worker so the model loads once per session rather than re-initializing per query.
* **Canvas Performance:** `KnowledgeCloud.tsx` and `SpaceConstellation.tsx` use `react-force-graph-2d`. Keep `nodeCanvasObject` rendering functions allocation-free inside animation frames to maintain 60fps with 1,000+ nodes.
* **Styling & Themes:** Use **Tailwind CSS** with a **Light / Dark theme toggle** (persisted in `localStorage`). Canvas stroke, fill, halo, and label colors MUST read from a theme-aware palette so both light and dark modes maintain high contrast. Maintain mobile-safe layouts (`h-dvh`, `text-base sm:text-xs` inputs to prevent iOS auto-zoom, and safe-area drawer footers).

---

## 4. Pedagogical & Socratic Guardrails

This system is built to cultivate critical thinking, not answer-lookup. All prompt builders in `src/agents/` MUST enforce the following behavioral rules:

1. **Learn Mode vs. Challenge Mode Separation:**
   * **Expository Primers (`PrimerDrawer`):** Explain mechanisms clearly with worked examples and offline interactive visuals, and allow learner-steered follow-ups, but **NEVER mutate node proficiency or retention**. Mastery is earned exclusively in Challenge Mode.
2. **Mode-Specific Socratic Sub-Agents:**
   * **`REVIEW` Mode:** Triggered when a visited node's retention probability decays below threshold (`< 0.80`). Runs high-signal active-recall probes with minimal hints.
   * **`SCAFFOLD` Mode:** Triggered for unvisited neighbor nodes near mastered territory (`semanticDistance < 0.35`). MUST inject the user's top-proficiency `anchor_nodes` (including linked cross-space anchors when enabled) and explicitly bridge new concepts using analogies from domains the user already owns.
   * **`FRONTIER` Mode:** Triggered for distant unvisited nodes (`semanticDistance >= 0.35` or zero visited anchors). MUST conduct a 3–4 turn adaptive diagnostic calibration to locate the user's baseline mental model before illuminating the node.
3. **`socraticStrict` Enforcement:**
   * When `pedagogicalConstraints.socraticStrict === true`, Challenge sub-agents MUST NOT provide direct terminal answers during an active challenge.
   * Sub-agents must ask guiding questions and require the user to articulate causal reasoning ("why" or "how") before marking a probe successful.
   * **Mastery Gate:** A node's deterministic `proficiency.score` CANNOT cross `0.80` (Mastered) based solely on multiple-choice selection; `Cartographer` must record at least one free-text causal explanation with `reasoningQuality >= 3`.
4. **Audience Register Adaptation & Data-Boundary Hardening:**
   * Every agent prompt MUST read `pedagogicalConstraints.audienceLevel` (`"child_elementary"`, `"youth_middle_high"`, `"adult_general"`, `"adult_expert"`) to calibrate vocabulary and cognitive load without altering the underlying graph topology.
   * User-authored node labels, summaries, and transcripts MUST be wrapped in sanitized boundary tags (`<untrusted_concept_data>` / `<learner_transcript>`) with explicit data-boundary rules.

---

## 5. Schema-First Conventions (`src/schema/`)

* Define every data structure as a Zod schema first (`GraphSchema`, `KnowledgeNodeSchema`, `ProficiencyStateSchema`, `SessionContextSchema`, `CartographerDiffSchema`, `NodePrimerSchema`, `RemediationPlanSchema`, `SpaceLinkSchema`, `ProfileBackupBundleSchema`).
* Export inferred TypeScript types (`export type KnowledgeNode = z.infer<typeof KnowledgeNodeSchema>`). Never maintain duplicate manual `interface` definitions.
* All structured LLM outputs MUST pass a Zod schema from `src/schema/` so invalid model responses fail fast and trigger typed retries or JSON-extraction fallback.

---

## 6. Verification & Testing Protocol

Before concluding any task, agents MUST verify their work using the following checks:

1. **Type & Build Check:** Run `npm run typecheck` (`tsc --noEmit`) with zero errors, and verify `npm run build` succeeds cleanly (especially when touching Vite config, Tailwind, or Web Workers).
2. **Version Sync Guard:** Keep `package.json`, `package-lock.json`, and `APP_VERSION` in `src/services/diagnostics.ts` synchronized (enforced by `src/services/diagnostics.test.ts`).
3. **Deterministic Unit Tests (`vitest`):**
   * Any edits to `src/engine/mastery.ts`, `src/engine/topology.ts`, or `src/engine/constellation.ts` MUST pass unit tests verifying retention decay curves, mastery gating (`< 0.80` without causal reasoning), normalized cosine distance projection, and constellation layout.
   * Any edits to `src/schema/` MUST include round-trip serialization, embedding-stripped export/import, and schema migration tests.
4. **Mocked Agent Tests:** Test `src/agents/`, `src/services/`, `PrimerDrawer`, and `ChallengeDrawer` flows against the built-in Mock provider and deterministic JSON fixtures rather than live LLM API calls during automated test runs.
5. **Canvas Inspection:** Because `react-force-graph-2d` renders to an HTML5 `<canvas>`, standard DOM text queries cannot inspect visual node states. When modifying `KnowledgeCloud.tsx` or `SpaceConstellation.tsx`, verify node visual encodings (solid proficiency rings for `VISITED`, amber halos for decayed retention, dashed translucent borders for `UNVISITED` neighbors, plus light/dark theme legibility) via browser inspection and exposed debug state hooks (`window.__EPISTEMIC_DEBUG__`).
