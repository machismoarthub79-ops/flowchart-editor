# Diagram JSON (v1) — `*.diagram.json`

Schema: [`schema/diagram.schema.json`](../schema/diagram.schema.json). VS Code validates `*.diagram.json` against it automatically (autocomplete + squiggles in the text editor).

```jsonc
{
  "version": 1,
  "meta": { "title": "Order approval", "type": "flowchart", "direction": "TB" }, // direction: TB | LR
  "nodes": [
    {
      "id": "n1", "label": "Start", "sublabel": "",
      "shape": "terminal",   // terminal | step | decision | merge | store | io | note | group
      "role": "default",     // default | focal | store | external | input | optional | risk
      "parent": null,        // id of a group node
      "pinned": false, "x": 0, "y": 0, "w": 160, "h": 48, // coordinates only kept when pinned
      "confidence": 0.93
    }
  ],
  "edges": [
    { "id": "e1", "source": "n1", "target": "n2", "label": "YES", "style": "solid", "direction": "forward", "highlight": false, "confidence": 0.88 }
  ],
  "notes": [{ "action": "guessed", "detail": "Label on n3→n5 unreadable, set to ?" }]
}
```

## Rules

- Unique ids; every edge endpoint must exist; **unknown fields are rejected** by the schema (import drops them and says so).
- Edge labels: at most 14 characters, UPPERCASE.
- The AI sends no coordinates. The editor writes `x`/`y` only for nodes you moved (`pinned: true`), so Git diffs stay small. Groups are always sized to wrap their children.
- Files are pretty-printed with a stable key order.

## Import repair & normalisation

Import and "Apply & save" run, in order:

1. **repair** — strip code fences / surrounding prose, trailing commas, `//` and `/* */` comments, smart quotes. On failure: line + column + hint.
2. **legacy** — non-v1 shapes (`boxes`/`connections`, `nodes`/`links`, `from`/`to`, `steps`/`arrows`, …) are mapped onto v1.
3. **normalize** — fill missing ids, drop edges to missing nodes, merge duplicate-label nodes, upper-case/trim edge labels, unknown shape → `step`, unknown role → `default`, fix invalid group parents. Each fix is reported.
