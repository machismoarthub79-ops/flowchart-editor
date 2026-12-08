# Security

Please report vulnerabilities privately through GitHub's **Report a vulnerability** (Security tab). Do not open a public issue.

Design notes: the webview has no network access (`default-src 'none'`, nonce'd scripts, `localResourceRoots` limited to `dist/` and `media/`), renders all text with `textContent`, and the extension never executes workspace code (`untrustedWorkspaces: supported`).
