# Releasing

## Build

```
npm ci
npm run smoke     # headless self-check (bridge, tiles, art)
npm run pack      # -> dist/htpc-kiosk-launcher-win32-x64/
```

CI does the same: pushing a `v*` tag runs `.github/workflows/build.yml`, which builds,
zips, and attaches the zip to a GitHub Release.

Note that the release deliberately ships **no brand artwork** — users generate it locally
with `--fetch-art` (see README). Don't commit `tiles/` or `build/logos/`.

## Code signing

Unsigned builds trigger SmartScreen's "Windows protected your PC" prompt once per machine
("More info → Run anyway"). Options, cheapest first:

| Option | Cost | Notes |
|---|---|---|
| **SignPath Foundation** | **Free** | Made for open-source projects. Requirements: OSI license (MIT ✓), public repo, project actively maintained and already released. Signing happens in their CI pipeline (integrates with the GitHub Actions workflow); the certificate names "SignPath Foundation" plus the project. Apply at [signpath.org](https://signpath.org) after the repo is public and v1 is tagged. |
| **Certum Open Source Code Signing** | ~$50/year | The classic budget option for OSS. Cloud-based signing (SimplySign — no hardware token needed), identity verification required. Once SimplySign Desktop exposes the cert in the Windows store, sign with `.\build\sign.ps1 -Thumbprint <thumbprint>`. |
| **Azure Artifact Signing** (formerly Trusted Signing) | $9.99/month | **Individuals are only eligible in the US/Canada; in the EU it is organizations-only** — not usable for an individual EU developer at the time of writing. |
| Stay unsigned | Free | Perfectly common for small OSS. SmartScreen reputation also accrues organically as downloads grow. Document the prompt in the README. |

Recommended path: release v1.0 unsigned → apply to SignPath Foundation (they require the
project to already be released) → wire their signing step into CI for v1.1+. Take Certum
instead if you want signatures immediately and don't mind ~$50/year.

## Release checklist

1. Bump `version` in `package.json`.
2. Update the repo URL in `package.json` if it still says CHANGEME.
3. `npm run smoke` green locally.
4. Commit, tag `vX.Y.Z`, push with tags — CI builds and drafts the release.
5. (When signing is set up) sign before zipping, or let SignPath's pipeline do it.
