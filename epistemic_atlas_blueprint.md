# Epistemic Atlas: Personalized Knowledge Acquisition Engine
**Target Kickoff:** Saturday, November 21, 2026 @ 3:00 PM  
**Core Goal:** A portable, local-first, zero-friction spatial learning engine that maps demonstrated proficiency across knowledge domains, projects semantic distance to unvisited territories, and spawns topology-aware Socratic sub-agents to build genuine critical thinking.

---

## 1. Core Concept & Novelty
Most existing EdTech relies on rigid, pre-authored linear curricula, while generic AI tutors lack persistent spatial memory of what a user actually understands. This system closes the loop by combining three layers:
1. **Dynamic Semantic Projection:** Unvisited topics are embedded and projected into a 2D force-directed cloud relative to the user's visited "center of mass," visually showing how far away a new territory is from mastered domains.
2. **Mastery & Decay Tracking:** Every visited node tracks proficiency and memory retention (via FSRS/Bayesian parameters), highlighting when old concepts need review versus when a user is ready to scaffold outward.
3. **Topology-Driven Sub-Agents:** Clicking any node spawns a specialized sub-agent whose pedagogical strategy adapts to where the node sits on the graph (`Review`, `Scaffold`, or `Frontier`) while enforcing strict Socratic guardrails (no direct answer-dumping).

---

## 2. Portable, Standalone Repo Architecture
Designed as a **Local-First Single-Page Web App (SPA)** so anyone—from your kids on a shared laptop to friends at a gathering—can open a link, switch profiles, or export/share their entire knowledge map as a single `.json` cartridge.

```text
epistemic-atlas/
├── src/
│   ├── schema/
│   │   ├── graph.ts           # Zod schemas: KnowledgeNode, Edge, ProficiencyState
│   │   └── session.ts         # SessionContext JSON injected into spawned sub-agents
│   ├── engine/
│   │   ├── embedder.worker.ts # Transformers.js Web Worker for local cosine distance
│   │   ├── topology.ts        # Computes "center of mass" & projects unvisited neighbors
│   │   └── mastery.ts         # Spaced-repetition decay & proficiency update math
│   ├── agents/
│   │   ├── cartographer.ts    # Evaluates session transcript -> emits graph diff JSON
│   │   ├── reviewAgent.ts     # Active recall & retrieval challenge prompt + rubric
│   │   ├── scaffoldAgent.ts   # Analogical bridging from high-proficiency anchor nodes
│   │   └── frontierAgent.ts   # 4-turn diagnostic calibration for unvisited territory
│   ├── components/
│   │   ├── KnowledgeCloud.tsx # react-force-graph-2d canvas with proficiency halos
│   │   ├── ChallengeDrawer.tsx# Split-pane Socratic workspace + micro-assessments
│   │   └── ProfileSwitcher.tsx# Instant local switch between "Dad", "Kids", or "Guest"
│   └── data/
│       └── starter-seeds.json # Pre-built starter cartridges (e.g., Physics, Computing)
├── package.json
└── README.md
```

### Tech Stack
* **Framework:** Vite + React + TypeScript
* **Local Persistence:** IndexedDB (via `Dexie.js`) or `SQLite WASM` + instant `.json` import/export
* **Client-Side Embeddings:** `@huggingface/transformers` (`all-MiniLM-L6-v2` in a Web Worker) for free, offline cosine similarity math
* **Spatial Visualization:** `react-force-graph-2d` (HTML5 Canvas rendering solid mastery rings for visited nodes and translucent "ghost" nodes for unvisited neighbors)
* **Agent Orchestration:** Vercel AI SDK (`ai`) + `Zod` structured outputs with Bring-Your-Own-Key (BYOK) or thin edge proxy

---

## 3. Data Contracts (JSON Schemas)

### Node & Proficiency Schema
```json
{
  "id": "bayesian_inference",
  "label": "Bayesian Inference",
  "summary": "Updating probability distributions for hypotheses as new evidence becomes available.",
  "embedding": [0.012, -0.044, "..."],
  "status": "VISITED",
  "proficiency": {
    "score": 0.82,
    "stability_days": 14.5,
    "last_reviewed": "2026-11-18T14:00:00Z",
    "evidence_count": 4
  }
}
```

### Sub-Agent Session Context Injection
Whenever a user clicks a node to begin a challenge, the UI constructs this payload and passes it to the spawned sub-agent:
```json
{
  "target_node": {
    "id": "stochastic_calculus",
    "label": "Stochastic Calculus",
    "current_proficiency": 0.12,
    "semantic_distance_from_frontier": 0.34
  },
  "anchor_nodes": [
    { "id": "measure_theory", "proficiency": 0.85 },
    { "id": "monte_carlo_methods", "proficiency": 0.92 }
  ],
  "session_mode": "SCAFFOLD",
  "pedagogical_constraints": {
    "audience_level": "adult_expert",
    "socratic_strict": true,
    "max_turns_before_diagnostic": 4
  }
}
```

---

## 4. Sub-Agent Modes & Guardrails
* **Review Mode (Decay-Triggered):** Triggered when a visited node's retention curve drops below threshold. Runs rapid active-recall probes with minimal hints.
* **Scaffold Mode (Analogical Bridging):** Triggered for unvisited nodes close to mastered territories (`distance < 0.35`). Explicitly maps new mechanics onto vocabulary and mental models from `anchor_nodes`.
* **Frontier Mode (Diagnostic Calibration):** Triggered for distant, unvisited territories. Runs a 3–4 turn adaptive diagnostic to locate the user's baseline intuition before illuminating the node on the map.
* **Critical Thinking Guardrail:** Sub-agents are instructed never to hand over final answers during an active challenge; proficiency increments only when the user articulates the *why* or solves a novel transfer probe.

---

## 5. Saturday 3:00 PM Kickoff Checklist
- [ ] **Step 1:** Run `npm create vite@latest epistemic-atlas -- --template react-ts`
- [ ] **Step 2:** Install core dependencies: `npm install react-force-graph-2d @huggingface/transformers zod ai dexie lucide-react`
- [ ] **Step 3:** Create `src/schema/graph.ts` and a 20-node `starter-seeds.json` spanning one personal technical domain and one kid-friendly science/history domain.
- [ ] **Step 4:** Render `KnowledgeCloud.tsx` with custom canvas node rings (proficiency score = ring fill; unvisited = dashed ghost circle) and verify interactive zoom/click.
- [ ] **Step 5:** Wire up the `ChallengeDrawer` with a single `Scaffold` sub-agent prompt and `Cartographer` JSON diff updater.