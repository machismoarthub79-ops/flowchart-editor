# Contributing

Thanks for helping! This is a small project; keep changes focused.

```bash
git checkout main && git pull origin main
git checkout -b feature/<short-name>
npm install
npm run build && npm test && npm run lint && npm run typecheck
```

- Run `npm run format` before committing (Prettier).
- Add a unit test for model/routing/check changes; `npm run test:e2e` for webview behaviour.
- Only MIT / Apache-2.0 / BSD / ISC / OFL (and EPL-2.0 for elkjs) dependencies. `npm run notices` fails the build otherwise.
- No network calls, no telemetry, no `innerHTML` in the webview.
- Good first issues are labelled `good first issue`.

See [docs/architecture.md](docs/architecture.md).
