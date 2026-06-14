# Katawright — Web Dashboard

Production-grade UI for the Katalon → Playwright migration platform. VS Code-style 3-pane
layout: project explorer, Monaco code viewer, and an insights panel (conversion metrics,
complexity ranking, flaky-locator review, live conversion log).

## Run

```bash
npm install
npm run dev        # http://localhost:4317
```

The dashboard talks to the engine (`../engine`) and reads the generated output (`../output`).

## Features
- **Convert** a Katalon project by server path + scope, or **Upload** a project `.zip`.
- **Explorer** of the generated framework with per-file `TODO(copilot)` counts.
- **Monaco** read-only code viewer with TypeScript syntax highlighting.
- **Overview**: step-conversion rate, locators (upgraded/flaky/parameterized), keywords, globals.
- **Complexity**: highest-risk test cases to review first.
- **Flaky**: locator-stability findings.
- **Download** the converted framework as a zip (excludes `node_modules`).

## API
- `GET /api/state` — migration report + output file tree
- `GET /api/file?path=…` — file content
- `POST /api/convert` — JSON `{ inputPath, scope }` or multipart `project` zip
- `GET /api/download` — zip of the generated framework
