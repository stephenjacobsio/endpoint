# Contributing

Use GitHub Flow: branch from up-to-date `main` on `feature/*`, `fix/*` or `chore/*`. Keep changes focused and open a pull request. CI builds/tests the backend, frontend and production image; fix failures before merging. No develop or release branches.

Write Conventional Commits: `feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`, `ci:`, `build:`, `perf:`. Optional scopes such as `feat(rest): add response filtering` are welcome. Mark breaking changes with `!` or a `BREAKING CHANGE:` footer. Describe behavior, migration impact and test evidence in pull requests. Do not rewrite shared history.

Follow the [local development guide](README.md#develop). Do not commit passwords, tokens or local database/key volumes. Keep outbound validation and account data ownership intact.

Merging is not releasing. See [RELEASING.md](RELEASING.md).
