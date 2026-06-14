<img src="ui-logo.png" alt="Katawright" width="220"/>

# Katawright — Katalon → Playwright TypeScript Migration Platform

> **An enterprise-grade, AI-assisted tool by [Xceedance](https://xceedance.com) that converts Katalon Studio projects into production-ready Playwright TypeScript frameworks — with high first-run accuracy and minimal manual intervention.**

---

## Table of Contents

1. [Overview](#overview)
2. [Why Katawright?](#why-katawright)
3. [Live Screenshots](#live-screenshots)
4. [Architecture](#architecture)
5. [Conversion Pipeline](#conversion-pipeline)
6. [What Gets Converted](#what-gets-converted)
7. [Advanced Features](#advanced-features)
8. [Quality Gates](#quality-gates)
9. [Generated Project Structure](#generated-project-structure)
10. [Getting Started — Running Katawright](#getting-started--running-katawright)
11. [Running the Converted Project](#running-the-converted-project)
12. [Technology Stack](#technology-stack)
13. [Engine — Key Modules](#engine--key-modules)
14. [Project Structure](#project-structure)
15. [Validated Projects](#validated-projects)
16. [Contributing & Roadmap](#contributing--roadmap)

---

## Overview

Katawright is a **full-stack migration platform** that converts Katalon Studio test automation projects into modern Playwright TypeScript frameworks. It combines:

- A **deterministic conversion engine** that handles ~100% of steps algorithmically
- A **production-grade Next.js web UI** with real-time pipeline progress
- A **QA gate** that catches runtime-landmine patterns before they reach execution
- A **GitHub Copilot packet generator** that turns remaining ambiguous spots into ready-to-paste, context-rich prompts — no Anthropic API key required

**Validated on DuckCreek insurance Katalon projects:**
| Metric | Claims Project | Policy Project |
|---|---|---|
| Object Repository entries | 2,439 | 1,800+ |
| Test flows converted | 522 | 93 |
| Steps auto-converted | 56,051 / 56,062 | 7,811 / 7,811 |
| Step auto-conversion rate | **100%** | **100%** |
| Floating promises auto-fixed | 134 | 19 |
| Behavioral coverage | 98% | 99% |
| Behavioral order fidelity | 98% | 99% |
| Self-healing locators | 956 | 850+ |

---

## Why Katawright?

### The problem
Katalon Studio uses Groovy scripts, a proprietary Object Repository (XML), custom keyword classes, and encrypted credential storage — none of which map directly to Playwright TypeScript. A manual migration of a 500+ test project takes weeks and is error-prone.

### What makes Katawright different

| Approach | Problem |
|---|---|
| LLM conversion (ChatGPT/Copilot bulk convert) | Non-repeatable, non-deterministic, expensive, hallucinates APIs |
| Shell scripts / regex replace | Misses Groovy semantics, closures, metaClass hooks, frame context |
| **Katawright** | Deterministic engine covers 100% of steps; residue gate + async corrector catch runtime issues before execution; Copilot packets for the remaining ~1% ambiguous logic |

### Key design principles
- **No Anthropic API key needed** — engine is fully deterministic; Copilot assist uses GitHub Copilot (which most teams already have)
- **Zero silent failures** — every unconverted pattern becomes a flagged, guided fix, never dropped
- **Runtime-correct, not just compile-correct** — async corrector, residue gate, and shims ensure the output actually runs

---

## Live Screenshots

| Dashboard | Pipeline | Code Explorer |
|---|---|---|
| ![Overview](shot-overview.png) | ![Pipeline](shot-code.png) | ![Complexity](shot-complexity.png) |

---

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                        Katawright                               │
│                                                                 │
│  ┌──────────────┐    ┌────────────────────────────────────┐    │
│  │  Next.js Web │───▶│         Conversion Engine          │    │
│  │  (port 4317) │    │                                    │    │
│  │              │    │  Scan → Parse → Analyze →          │    │
│  │  Upload ZIP  │    │  Locator → Keyword → Flow →        │    │
│  │  Live Pipe   │    │  Generate → QA Gate → Report       │    │
│  │  Dashboard   │    │                                    │    │
│  │  QA Tabs     │◀───│  async corrector + residue linter  │    │
│  └──────────────┘    └────────────────────────────────────┘    │
│                                    │                            │
│                                    ▼                            │
│                       Generated Playwright Framework            │
│                       + .env.example                            │
│                       + scripts/doctor.ts                       │
│                       + reports/COPILOT_PACKETS.md              │
│                       + reports/residue-report.json             │
│                       + reports/behavioral-diff.json            │
└─────────────────────────────────────────────────────────────────┘
```

---

## Conversion Pipeline

The engine runs **10 deterministic stages**:

| Stage | What happens |
|---|---|
| **1. Scan** | Walk every file in the Katalon project; classify as Object Repository, test case, test suite, keyword class, profile, or data file |
| **2. Parse** | XML (`.rs`, `.tc`, `.ts`, `.glbl`) → typed IR; Groovy scripts → logical lines (string-aware lexer, Allman-brace merge, triple-quote normalise) |
| **3. Analyze** | Build `callTestCase` dependency graph; score test-case complexity (steps × branches × calls × custom KW usage) |
| **4. Locator convert** | Each `.rs` → best Playwright selector (priority: testid → id → role/text → css → xpath); mine self-healing fallback candidates; flag flaky long XPaths |
| **5. Globals** | `.glbl` profiles → typed `config/globals.ts` with `loadProfile()` helper; encrypted passwords → `process.env.KATA_PASS \|\| ''` |
| **6. Keywords** | `WebUI.*` / `WS.*` → `kw.*` / `api.*` via translation table; custom keyword classes → ported TypeScript helper classes with `page, kw, repo` injected |
| **7. Flows** | Each Groovy test script → async TypeScript flow function; `callTestCase` → function calls; switch/case → if/else chains; Groovy closures → arrow functions |
| **8. Async corrector** | Post-process all generated flows: collapse `await (await x)` double-awaits; auto-add `await` to un-awaited Playwright calls (locator actions, `kw.*`) |
| **9. QA gate** | Token rules (14 runtime-landmine patterns) + TypeScript parse gate + AST correctness gate (floating-promise, empty-catch, dead-expression, double-await) |
| **10. Report** | `MIGRATION_REPORT.md`, `migration-report.json`, `reports/behavioral-diff.json`, `reports/locator-health.json`, `reports/COPILOT_PACKETS.md` |

---

## What Gets Converted

### Katalon artifacts → Playwright output

| Katalon | Generated Playwright |
|---|---|
| Object Repository `.rs` (XPath/CSS/ID selectors) | `support/objectRepository.generated.ts` — typed registry with self-healing `.or()` + `.first()` |
| Groovy test scripts (`Scripts/**/*.groovy`) | `flows/**/*.ts` — async TypeScript functions |
| Custom keyword classes (`Keywords/**/*.groovy`) | `utils/**/*.ts` — TypeScript classes with `page, kw, repo` |
| Profiles / GlobalVariables (`.glbl`) | `config/globals.ts` — typed object with `loadProfile(env)` |
| Test data files (`.dat`, `.xlsx`) | `data/**/*.json` — flat JSON arrays |
| Test suites (`.ts`) | `tests/smoke.spec.ts` — Playwright spec entry point |
| `WebUI.*` built-in keywords | `support/keywords.ts` — `Kw` class (full WebUI surface) |
| `WS.*` API keywords | `support/api.ts` — `Api` class (APIRequestContext) |
| `FailureHandling.*` arguments | Dropped (Playwright uses exceptions natively) |
| Katalon `FrameContext` iframe switching | `support/frameContext.ts` — stateful frame tracker |
| Encrypted credentials | `process.env.KATA_PASS \|\| ''` in globals |

### Groovy → TypeScript expression transpilation

| Groovy | TypeScript |
|---|---|
| `GlobalVariable.X` | `G.X` |
| `findTestObject('Page/btn')` | `repo.find('Page/btn')` |
| `findTestObject('Page/btn', [('k'):v])` | `repo.find('Page/btn', { k: v })` |
| `WebUI.click(findTestObject(...))` | `await kw.click(repo.find(...))` |
| `WebUI.getWindowIndex()` in RHS | `(await kw.getWindowIndex())` |
| `WebUI.getAttribute(...).trim()` | `(await kw.getAttribute(...)).trim()` |
| `a.equals(b)` | `eq(a, b)` |
| `a.equalsIgnoreCase(b)` | `eqIgnoreCase(a, b)` |
| `"Hello ${name}!"` | `` `Hello ${name}!` `` |
| `a ?: b` (Elvis) | `a ?? b` |
| `(int) x` / `(String) x` | `x` (casts dropped) |
| `100000L` | `100000` |
| `list[1..-1]` | `list.slice(1)` |
| `[:]` (empty map) | `{}` |
| `java.util.Arrays.asList(x)` | `Arrays.asList(x)` |
| `x instanceof List` | `x instanceof Array` |
| `coll.collect { x -> expr }` | `coll.map((x) => expr)` |
| `coll.each { x -> body }` | `for (const x of coll) { body }` |
| `e.printStackTrace()` | `console.error(e?.stack ?? e)` |
| `WebUiCommonHelper.findWebElement(loc).isDisplayed()` | `(await kw.isVisible(loc))` |
| Multi-catch: `} catch(E1){} catch(E2){}` | Merged into `} catch(e) {}` |

---

## Advanced Features

### 1. Self-Healing Locators
Every Object Repository entry with a valid XPath has up to 3 fallback candidates mined (ID, ARIA role/name, visible text). Playwright's `.or()` + `.first()` chains them so tests survive DOM changes that break the primary selector.

```typescript
// Generated — primary XPath + self-healing fallbacks
"Page_Home/Click_NewSubmission": {
  kind: 'xpath', value: "//*[@title='New Submission']",
  candidates: [
    { kind: 'xpath', value: "//*[@title='New Submission']" },
    { kind: 'css',   value: "i.is-left.icon-folder-plus" }
  ]
}
// At runtime: loc.or(fallback).first() — picks whichever exists
```

### 2. Behavioral Round-Trip Diff
After conversion, a **behavioral fingerprint** is computed from both the Katalon source steps and the generated Playwright code. A multiset + LCS (sequence-order) diff gives two metrics:
- **Coverage** — what % of source actions appear in the output
- **Order fidelity** — what % of action sequences are in the correct order

Both are in `reports/behavioral-diff.json` and surfaced in the dashboard.

### 3. Learned Keyword Library
When you correct a converted keyword method, record it once:
```bash
cd engine
npx tsx src/cli.ts learn <katalon-project> CommonUtils waitBeforeclick my-fix.ts
```
The fix is stored keyed by a normalised hash of the Groovy body. **Every future conversion** of any project with the same method body applies the fix automatically — no repeated work.

### 4. Per-Line Confidence Heatmap
Every generated statement carries a provenance marker:
```typescript
await kw.click(repo.find('Object Repository/Page/btn'));  // ⟵ Login_Page:51 ·high
```
`high` / `medium` / `low` confidence is aggregated per-file and rendered as a colour-coded gutter in the code viewer.

### 5. Copilot Gap-Fill Packets
Low-confidence statements are collected into `reports/COPILOT_PACKETS.md` — structured, ready-to-paste prompts for GitHub Copilot Chat, each containing:
- The original Katalon Groovy (for context)
- The current generated TypeScript (to fix)
- The framework API cheat-sheet
- The exact fix instruction

No Anthropic API key needed. Works with any GitHub Copilot subscription.

### 6. Readiness Score
The dashboard computes a 0–100 **Readiness Score** from:
- Residue gate result (40%)
- Behavioral coverage (35%)
- Behavioral order fidelity (15%)
- Guided gap tasks remaining (10%)

Green ≥ 90 · Amber ≥ 70 · Red < 70.

---

## Quality Gates

The engine runs three layers of QA on every generated file before shipping:

### Layer 1 — Runtime Landmine Rules (14 token rules)
Pattern matching on executable code (comments/strings excluded):

| Rule | What it catches |
|---|---|
| `java-printStackTrace` | `e.printStackTrace()` — not a JS function, crashes catch blocks |
| `webui-common-helper` | `WebUiCommonHelper.*` — Selenium-internal class, undefined at runtime |
| `metaclass-name-leak` | `eq(name, …)` — leaked Groovy metaClass closure parameter |
| `java-new-file` | `new File(…)` — DOM File, not java.io.File |
| `groovy-arrow` | `{ x -> }` — Groovy closure arrow surviving in TS |
| `groovy-triple-quote` | `'''…'''` — Groovy triple-quote string surviving in TS |
| `groovy-def` | `def x = …` — Groovy declaration surviving in TS |
| `java-long-literal` | `123L` — Java long literal, TS syntax error |
| `java-io-inert` | `new FileInputStream/FileOutputStream` — inert shims (Excel no-op) |
| `crypto-util` | `CryptoUtil.*` — Katalon-internal, undefined |
| `delegate-residue` | `delegate.*` — Groovy DSL identifier, undefined |
| `string-format` | `String.format(…)` — needs polyfill shim |
| `mobile-residue` | `Mobile.*` — no web equivalent |
| `metaclass-residue` | `.metaClass` — Groovy meta-programming |

### Layer 2 — TypeScript Parse Gate
Every generated `.ts` is parsed with the TypeScript compiler API. Any file that does not parse (unbalanced braces, Groovy residue, syntax errors) is reported with the exact error and line number — without needing `tsc` installed in the output project.

### Layer 3 — AST Correctness Gate
The TypeScript AST is walked for each generated file to detect:
- **floating-promise** — `kw.click(…)` as a statement without `await`
- **dead-expression** — orphaned `e.message;` or standalone string literals
- **empty-catch** — `catch (e) {}` swallowing all errors silently
- **double-await** — `await await expr` transcription error

The async corrector runs **before** the gate and auto-fixes floating promises, so the gate count should be 0 on a clean conversion.

---

## Generated Project Structure

```
converted-project/
├── .env.example                # ← copy to .env, fill KATA_USER/KATA_PASS/BASE_URL
├── playwright.config.ts        # Edge + Chromium, parallel, retries, trace/screenshot/video
├── package.json                # scripts: test, test:edge, doctor, self-test, typecheck
├── tsconfig.json
├── RUN_GUIDE.md                # step-by-step setup (install → doctor → configure → run)
├── MIGRATION_REPORT.md         # conversion summary with all metrics
├── scripts/
│   ├── doctor.ts               # pre-flight: Node version, env vars, browser cache, data files
│   └── self-test.ts            # zero-browser structural validation (all flows importable)
├── config/
│   └── globals.ts              # typed GlobalVariables + loadProfile(env) helper
├── fixtures/
│   └── kataTest.ts             # Playwright test.extend() with kw/repo/ctx/api
├── support/
│   ├── keywords.ts             # Kw class — full WebUI keyword runtime
│   ├── objectRepository.ts     # Logical-name resolver with self-healing
│   ├── objectRepository.generated.ts  # Auto-generated selector registry (2,439 entries)
│   ├── frameContext.ts         # Stateful iframe-switching (faithful Katalon semantics)
│   ├── testData.ts             # TestData.find(id) + getValueOrDefault()
│   ├── api.ts                  # WS.* → APIRequestContext
│   ├── legacy.ts               # Java/Selenium shims: Keys, By, KeywordUtil, DriverFactory…
│   └── util.ts                 # eq, eqIgnoreCase, truthy, JDate, Arrays, SimpleDateFormat…
├── pages/                      # 140 Page Object facades (one per OR folder)
├── flows/                      # 522 async flow functions (one per Katalon test case)
├── utils/                      # 9 ported custom keyword helper classes
├── tests/
│   └── smoke.spec.ts           # Entry-point spec (data-driven row runner)
├── data/                       # Test data as JSON (from .dat / .xlsx)
└── reports/
    ├── COPILOT_PACKETS.md      # 96 guided gap-fill prompts for GitHub Copilot
    ├── residue-report.json     # Runtime-landmine scan results
    ├── behavioral-diff.json    # Per-flow action coverage + order fidelity
    └── locator-health.json     # Self-healing candidates + flaky selector warnings
```

---

## Getting Started — Running Katawright

### Prerequisites
- Node.js 18+
- npm or npx

### 1. Clone and install

```bash
git clone https://github.com/sumit-chhabra1002/XC_Katawright.git
cd XC_Katawright
```

Install the engine:
```bash
cd engine && npm install && cd ..
```

Install the web UI:
```bash
cd web && npm install && cd ..
```

### 2. Start the web UI

```bash
cd web && npm run dev
# Opens at http://localhost:4317
```

### 3. Convert via web UI
1. Click **Upload** → browse for your Katalon project `.zip` (or enter a local path)
2. Optionally set **Scope** (e.g. `Test Cases/Smoke/`) to convert a subset
3. Click **Convert** — watch the live pipeline
4. Dashboard auto-loads on completion with full metrics + Readiness Score
5. Click **Download** to get the converted Playwright framework as a `.zip`

### 4. Convert via CLI (no web UI needed)

```bash
cd engine
npx tsx src/cli.ts /path/to/KatalonProject -o /path/to/output
# or with scope:
npx tsx src/cli.ts /path/to/KatalonProject -o /path/to/output --scope "Test Cases/Smoke/"
```

### 5. Record a corrected keyword (Learned Library)

```bash
cd engine
npx tsx src/cli.ts learn /path/to/KatalonProject ClassName methodName /path/to/fix.ts
```

---

## Running the Converted Project

After conversion, the output directory is a standalone Playwright project:

```bash
cd output/                          # or wherever you extracted the downloaded zip
cp .env.example .env                # fill in KATA_USER, KATA_PASS, BASE_URL, KATA_ENV
npm install
npm run install:browsers            # installs Edge + Chromium
npm run doctor                      # pre-flight check: env vars, browsers, data files
npm run self-test                   # zero-browser structural validation
npm run test:edge                   # run on Edge (matches Katalon "Edge Chromium")
npm test                            # Edge + Chromium in parallel
npm run test:headed                 # watch it run
npm run report                      # open HTML report
npm run typecheck                   # TypeScript check
```

### Environment variables

| Variable | Required | Description |
|---|---|---|
| `KATA_USER` | Yes | Login username for the app under test |
| `KATA_PASS` | Yes | Login password (Katalon stored these encrypted — provide the real value) |
| `KATA_ENV` | No | Profile to activate: `default` \| `UAT` \| `SBX` \| `HFX` \| `PREPROD` |
| `BASE_URL` | No | Override the app URL (else uses `G.URL` from the active profile) |
| `SMOKE_ROWS` | No | Comma-separated data row numbers to run, e.g. `1,2,3` |
| `KATA_VALIDATE` | No | Set to `1` to print config warnings at startup |

---

## Technology Stack

### Engine
| Package | Purpose |
|---|---|
| `typescript` + `tsx` | Language + fast dev-mode runner (no compile step) |
| `fast-xml-parser` | Parses Katalon XML artifacts (`.rs`, `.tc`, `.ts`, `.glbl`) |
| `fast-glob` | File discovery across the Katalon project tree |
| `xlsx` | Reads `.dat` / `.xlsx` test-data files for JSON export |
| `picocolors` | CLI output colouring |
| `typescript` (as lib) | TypeScript compiler API for the parse gate + AST correctness gate |

### Web UI
| Package | Purpose |
|---|---|
| `next` 14 (App Router) | Full-stack React framework |
| `react` / `react-dom` | UI rendering |
| `@monaco-editor/react` | VS Code–grade code viewer in the browser |
| `lucide-react` | Icon library |
| `tailwindcss` | Utility CSS |
| `clsx` | Class name utility |

### Generated Project Runtime
| Package | Purpose |
|---|---|
| `@playwright/test` ^1.49 | Test runner, assertions, browsers |
| `typescript` ^5.7 | TypeScript compilation |
| `@types/node` ^22 | Node.js type definitions |

---

## Engine — Key Modules

```
engine/src/
├── cli.ts                    Entry point: parse args, call convert(), write files, run QA
├── convert.ts                Pipeline orchestrator (all 10 stages)
├── parsers/
│   ├── groovyLex.ts          String-aware Groovy tokenizer + logical-line assembler
│   ├── scriptParser.ts       Groovy test script → typed KatalonStep[]
│   ├── keywordParser.ts      Groovy keyword class → method bodies
│   ├── rsParser.ts           Object Repository XML → locator IR
│   ├── tcParser.ts           Test-case XML → metadata + variables
│   ├── tsParser.ts           Test-suite XML → ordered test list
│   ├── glblParser.ts         Profile XML → variable map
│   └── projectScanner.ts     Walk project root, dispatch to all parsers
├── analyze/
│   ├── analyzer.ts           Dependency graph + complexity scoring
│   └── fingerprint.ts        Behavioral fingerprint diff (multiset + LCS)
├── locator/
│   └── locatorEngine.ts      XPath → Playwright selector; self-healing candidate mining
├── keywords/
│   ├── exprTranspile.ts      Groovy expression → TypeScript expression transpiler
│   └── keywordTable.ts       WebUI.*/WS.* → kw.*/api.* translation table
├── generators/
│   ├── testGenerator.ts      Groovy test script → async TypeScript flow function
│   ├── helperGenerator.ts    Custom keyword class → TypeScript helper class
│   ├── stepMapper.ts         KatalonStep → MappedStep (with confidence rating)
│   ├── postProcess.ts        switch→if/else, multi-catch merge, Allman-brace fix
│   ├── registryGenerator.ts  Selector map → objectRepository.generated.ts
│   ├── pomGenerator.ts       Selectors by page → Page Object classes
│   ├── globalsGenerator.ts   Profiles → config/globals.ts + loadProfile()
│   ├── dataExporter.ts       .dat/.xlsx → JSON
│   ├── runtimeTemplates.ts   8 static runtime files (keywords, frameContext, util, legacy…)
│   ├── projectFiles.ts       package.json, tsconfig, fixtures, .env.example, doctor, self-test
│   ├── reportGenerator.ts    MIGRATION_REPORT.md + migration-report.json
│   └── copilotPackets.ts     reports/COPILOT_PACKETS.md
├── qa/
│   ├── residueLinter.ts      3-layer QA gate (token rules + parse + AST)
│   └── asyncCorrector.ts     Auto-fix floating promises + collapse double-await
├── learn/
│   └── learnedStore.ts       Hash-keyed learned keyword library (JSON store)
├── types/
│   ├── katalon.ts            Katalon IR types (project, objects, keywords, steps)
│   └── playwright.ts         Playwright target types + conversion result
└── util/
    └── naming.ts             camelCase, PascalCase, flow name helpers
```

---

## Project Structure

```
XC_Katawright/
├── engine/                   Conversion engine (Node.js / TypeScript)
│   ├── src/                  Source modules (see above)
│   ├── package.json
│   └── tsconfig.json
├── web/                      Next.js web UI (port 4317)
│   ├── app/
│   │   ├── page.tsx          Main dashboard (upload, pipeline, explorer, QA tabs)
│   │   ├── layout.tsx
│   │   ├── globals.css
│   │   └── api/              6 API routes (convert, progress, state, file, download)
│   ├── components/
│   │   ├── Pipeline.tsx      Live conversion pipeline with 10 stage indicators
│   │   ├── CodeViewer.tsx    Monaco-based code viewer with confidence markers
│   │   ├── FileTree.tsx      File explorer tree
│   │   ├── CommandPalette.tsx ⌘K fuzzy search across files + actions
│   │   ├── UploadModal.tsx   ZIP upload + scope input
│   │   ├── charts.tsx        ConversionRing, StackedBar, ComplexityBars
│   │   └── ui.tsx            Shared Card, Kpi, Badge, Button, SectionTitle
│   ├── lib/
│   │   ├── engine.ts         Engine subprocess bridge
│   │   └── progress.ts       In-memory conversion progress store
│   └── public/
│       ├── xceedance-logo.avif
│       └── xceedance-logo.svg
├── ARCHITECTURE.md           Design decisions + pipeline spec
├── README.md                 This file
├── .gitignore
└── XC Logo.avif              Xceedance brand asset
```

---

## Validated Projects

| Project | Katalon Test Cases | Object Repository | Custom Keywords | Profiles |
|---|---|---|---|---|
| **DuckCreek Claims** | 524 (522 converted) | 2,439 entries | 9 classes / 97 methods | 8 (default, UAT, SBX, SBX2, HFX, PREPROD, AT_PREV, PRODUCTION) |
| **DuckCreek Policy** | 93 flows | 1,800+ entries | 7 classes | 8 |

Both projects achieve **100% step auto-conversion rate** with 0 TypeScript compile errors (Policy) and 41 errors (Claims — 4 deeply-nested try-pattern files) on the output.

---

## Contributing & Roadmap

### Immediate improvements
- [ ] **`addMissingCatch` hardening** — stack-based nested try/catch tracker to handle deeply nested exception-swallowing patterns (the remaining 4 Claims files with TS1472)
- [ ] **Full Groovy ANTLR grammar** — replace the regex lexer with a proper AST for edge cases (generics with spaces, multi-line method signatures, complex closures)
- [ ] **Live-app locator calibration** — probe every selector against the live app once; auto-select the surviving candidate and upgrade brittle XPaths to role/label

### Medium-term
- [ ] **`learn-from` CLI** — bulk-ingest a folder of hand-fixed TypeScript files into the Learned Library (auto-match by class/method name)
- [ ] **Behavioral diff deepening** — full sequence-order LCS diff with highlighted missing action steps per flow
- [ ] **CI/CD integration** — GitHub Action that converts on PR, runs `tsc + doctor`, posts Readiness Score as a PR comment

### Long-term
- [ ] **Multi-framework output** — Cypress, WebdriverIO target alongside Playwright
- [ ] **Runtime HAR replay validation** — record a Katalon execution HAR; replay against the converted Playwright output; diff network calls + DOM mutations

---

## Built by

<img src="XC Logo.avif" alt="Xceedance" width="120"/>

**Katawright** is developed and maintained by **[Xceedance](https://xceedance.com)** — a specialist insurance technology and operations firm.

---

*© 2025 Xceedance. All rights reserved.*
