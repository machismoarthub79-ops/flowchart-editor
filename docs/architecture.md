# Architecture

```
Extension host (Node)                      Webview (sandboxed, no network)
  DiagramEditorProvider  ── postMessage ──   main.ts  → state.ts
  (CustomTextEditorProvider)                  layout (elkjs) → route.ts → render/svg.ts
  commands/ (prompts, import)                 editor/ (interact, actions, panel)
  model/ (repair, legacy, normalize,          checks/geometry.ts
          validate, analyze, serialize)       export/ (svg, png, pdf)
```

- **The JSON text document is the single source of truth.** The webview sends the full new text (`edit`); the host applies it with a `WorkspaceEdit`. That gives undo/redo, dirty state, save, Git and multi-window sync for free.
- **Echo guard:** `edit` carries `baseVersion`. The host replies with `update` (new version) after every edit; the webview keeps one edit in flight and coalesces the rest. A stale `baseVersion` makes the host resend its text.
- **Layout:** elkjs (layered) places nodes only. `route.ts` then routes every arrow itself (right angles, spread ports, lanes, obstacle avoidance), so pinned/dragged nodes need no special casing. Pinned coordinates are overlaid by `compose()`.
- **Rendering** never uses `innerHTML`; text is set via `textContent`. The same renderer produces the editor view (VS Code CSS variables) and exports (fixed palette, literal attributes).
- **Checks** run 200 ms after each change, show in the side panel and as VS Code diagnostics (Problems panel).

## Adding a shape

1. Add it to `Shape`/`SHAPES` in `src/model/types.ts` and the enum in `schema/diagram.schema.json`.
2. Draw it in `drawShape()` and handle its boundary in `portPoint()` (`src/webview/render/shapes.ts`).
3. Optionally size it in `sizeFor()` (`src/webview/layout/layout.ts`), mention it in `prompts/`, add a toolbar button in `main.ts`.
