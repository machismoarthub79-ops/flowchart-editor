# Diagram From Photo

Turn a photo of a flow diagram into an **editable diagram inside VS Code** — free, open source, no accounts, no network.

1. Give your photo to **GitHub Copilot Chat** (or Claude, or any chat) together with this extension's prompt.
2. The AI answers with diagram **JSON**.
3. Save it as `name.diagram.json` (or run **Diagram: Import From Clipboard**).
4. The file opens in a **visual editor**: move boxes, edit text, add arrows.
5. Export **PNG, SVG or PDF**. Every edit is saved back to the same JSON file, so it diffs cleanly in Git.

## Quick start

1. `Ctrl/Cmd+Shift+P` → **Diagram: Copy AI Prompt (Short)** (use _Full_ for the strongest models).
2. Paste into Copilot Chat, attach the photo, send.
3. Copy the reply, then **Diagram: Import From Clipboard**. Messy output (code fences, extra prose, trailing commas, smart quotes) is repaired automatically; a "What changed" message lists every fix.
4. Edit. Export with the **PNG / SVG / PDF** toolbar buttons or the command palette.

Prefer a reusable prompt? **Diagram: Create Copilot Prompt File** writes `.github/prompts/photo-to-diagram.prompt.md` (asks first, never overwrites silently).

## One-step: Create Diagram From Image

Right-click a PNG/JPG/WebP/GIF in the Explorer, or run **Diagram: Create Diagram From Image (AI)**.
Pick GitHub Copilot (needs a vision-capable model) or Claude (Anthropic API key, kept in VS Code secret storage).
The image is sent to the chosen provider only after you confirm. The reply is repaired, validated
(one automatic retry on failure), saved as `<image>.diagram.json` (never overwrites) and opened in the editor.
Settings: `diagramFromPhoto.aiProvider`, `anthropicModel`, `copilotModelFamily`.

## The editor

| Do this                | How                                                                               |
| ---------------------- | --------------------------------------------------------------------------------- |
| Select / multi-select  | Click, Shift-click, drag a marquee                                                |
| Move                   | Drag (snaps to a 4px grid, pins the node). Arrow keys nudge 4px, Shift+Arrow 16px |
| Edit text              | Double-click, or `F2`                                                             |
| Add node               | Toolbar shape buttons (adds + connects to the selected node), `Shift+A`           |
| Connect                | Select a node, drag from a round handle onto another node                         |
| Re-connect             | Select an arrow, drag one of its end handles                                      |
| Duplicate / delete     | `Ctrl/Cmd+D` / `Delete`                                                           |
| Group                  | Select nodes → **Group sel.**                                                     |
| Pan / zoom             | Space-drag or middle-drag / mouse wheel, `+` `-`, **Fit**                         |
| Compare with the photo | **Reference photo…** (kept in memory only, never saved or exported)               |
| Low-confidence items   | Dotted amber outline + **Check** chip; click the chip to confirm                  |
| Undo / redo            | VS Code's own — one drag = one undo step                                          |

The side panel shows properties of the selection, live **Checks** (also in the Problems panel, with one-click **Fix** where possible) and an **Analysis** of the diagram.

## JSON format

See [docs/json-format.md](docs/json-format.md). The AI sends **no coordinates**; layout is computed. Only nodes you drag get saved coordinates (`"pinned": true`).

## Settings

`diagramFromPhoto.layoutDirection`, `gridSnap`, `exportScale` (1/2/3), `exportBackground`, `pdfPageSize`, `theme` (export palette), `showConfidenceMarks`.

## Privacy

No network calls, no telemetry, no AI calls. The webview runs with a strict CSP (`default-src 'none'`). Your photo never goes anywhere except into the chat _you_ choose.

## Known gaps (v0.1)

- Fonts are not bundled yet: exports use the system font stack (Inter/Segoe UI/Helvetica fallback). Bundling OFL fonts is tracked for 0.2.
- Arrow "hops" on crossings, size presets, Mermaid / draw.io export, and vscode.dev support are not implemented yet.
- Layout is computed on the main thread (elkjs); very large diagrams (300+ nodes) may stutter.

## Development

```bash
npm install
npm run build        # bundles extension + webview into dist/
npm test             # unit tests (vitest)
npm run test:e2e     # headless webview tests (needs Playwright + Chromium)
npm run package      # builds a .vsix
```

Press **F5** in VS Code to launch an Extension Development Host. See [CONTRIBUTING.md](CONTRIBUTING.md) and [docs/architecture.md](docs/architecture.md).

MIT licensed. Third-party notices: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
