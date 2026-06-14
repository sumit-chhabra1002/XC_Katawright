# Katawright — Katalon → Playwright (TypeScript) Migration Platform

> **Goal:** Convert enterprise Katalon Studio projects into production-ready Playwright
> TypeScript frameworks with high first-run success and minimal manual fixes.

## 1. Guiding principle (why this design)

The conversion **must be reliable and repeatable at enterprise scale** (this reference
project has **2,439 object-repository entries, ~950 Groovy scripts, 524 test cases, 131
test suites, 9 custom keywords, 4 profiles**). An LLM converting thousands of files
blindly is neither repeatable nor cheap, and the client has **no Anthropic API key — only
GitHub Copilot**.

Therefore the platform is a **deterministic conversion engine** (TypeScript/Node) that
does the heavy, mechanical ~85% algorithmically, and **GitHub Copilot assist artifacts**
(`.github/copilot-instructions.md` + reusable `*.prompt.md` files) that let the client's
licensed Copilot finish the genuinely ambiguous ~15% (complex custom Groovy logic, fuzzy
business validations). Every spot the engine cannot fully resolve becomes a richly
annotated, Copilot-ready `TODO` with full source context — never silent data loss.

```
Katalon project  ──►  [ Deterministic Engine ]  ──►  Playwright TS framework
                          │                              + Copilot assist files
                          │                              + Migration report
                          └─ flags ambiguous spots ─► TODO(copilot) stubs w/ context
```

## 2. Pipeline (10 stages, all deterministic except where noted)

| # | Stage | What it does |
|---|-------|--------------|
| 1 | **Scan** | Walk project, classify every file, build the artifact inventory |
| 2 | **Parse** | XML (`.rs/.tc/.ts/.glbl`) + Groovy (`scripts`, `keywords`) → typed IR |
| 3 | **Dependency analysis** | `callTestCase` graph, ObjectRepository usage, GlobalVariable usage, keyword usage, test-data usage → dependency graph + complexity score |
| 4 | **Architecture plan** | Decide POM grouping (by OR folder), fixture surface, globals module shape |
| 5 | **Locator conversion** | Each `.rs` → best Playwright locator (priority: testid→id→role→css→xpath), parameterized locators → functions, flaky-XPath detection |
| 6 | **Keyword migration** | Built-in `WebUI.*`/`WS.*` → Playwright via translation table; custom keywords → TS helper classes (clean ones fully; complex ones stubbed for Copilot) |
| 7 | **Test conversion** | Each script → Playwright `test()`; `callTestCase` → reusable flow function calls; switch/case + data loops preserved |
| 8 | **Validation enhancement** | Map Katalon `verify*`/`assert*` → Playwright `expect()` |
| 9 | **Best-practice enforcement** | auto-wait (drop manual sleeps where safe), web-first assertions, APIRequestContext, fixtures |
| 10 | **Final validation** | TypeScript compile check + Playwright list/dry-run + report |

## 3. Components

```
Katawright/
  engine/                     Deterministic conversion engine (the workhorse, runs offline)
    src/
      types/                  Domain model: Katalon IR + Playwright target IR
      parsers/                .rs .tc .ts .glbl groovy-script groovy-keyword + scanner
      analyze/                Dependency graph + complexity scoring
      locator/                XPath/CSS → Playwright locator engine
      keywords/               WebUI/WS keyword → Playwright translation table
      generators/             POM, test, fixtures, globals, config, package.json, README
      copilot/                Emits .github/copilot-instructions.md + *.prompt.md
      report/                 Migration report (JSON + Markdown)
      cli.ts                  `katawright convert <project> -o <out>`
  server/                     Fastify API (wraps engine: upload, convert job, status) [slice 2]
  web/                        Next.js + Tailwind + shadcn dashboard (explorer/diff/logs) [slice 2]
  output/                     Generated Playwright framework lands here
  _sample_katalon/            The real reference project (input, gitignored)
```

## 4. Generated Playwright framework shape (target)

```
playwright-framework/
  tests/                test specs (1 per converted Katalon flow)
  pages/                Page Object Model (grouped by Object Repository folder)
  components/           shared UI components (Telerik combo, shadow-DOM helpers)
  fixtures/             Playwright fixtures (auth, page objects, test data)
  flows/                reusable flows (from callTestCase chains)
  utils/                ported custom-keyword helpers
  api/                  APIRequestContext wrappers (from WS.* usage)
  config/               env/profile config (from .glbl profiles)
  constants/            global variables, locators constants
  data/                 test data (.dat/.xlsx → json/csv)
  playwright.config.ts  Edge/Chromium, parallel, trace/screenshot/video, retries
  tsconfig.json  package.json  README.md
  .github/copilot-instructions.md + prompts/   <- Copilot finishes the TODOs
```

## 5. Technology

- **Engine:** Node 24, TypeScript, `fast-xml-parser` (XML), a purpose-built Groovy
  tokenizer/line analyzer (full Groovy AST is overkill; Katalon scripts are a constrained
  dialect). Run via `tsx`.
- **Server (slice 2):** Fastify + TypeScript, SQLite (better-sqlite3), local FS workspace.
- **Web (slice 2):** Next.js (App Router), React, Tailwind, shadcn/ui, Monaco editor.
- **Target output:** `@playwright/test` 1.49+, TypeScript, Chromium/Edge channel.

## 6. Non-negotiable conversion rules

Never drop a dependency, business validation, or execution-flow branch. Anything not
fully convertible is preserved as a `TODO(copilot)` stub carrying the original Groovy and
a pointer to the matching `*.prompt.md`, so coverage is never silently lost.
