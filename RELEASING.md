# Releasing Endpoint

## Normal development

Clone → configure and run locally → short-lived branch → pull request → CI → merge to main. CI never logs into Docker Hub or creates releases. Git tags are the only published version authority. Publishing is always explicit: either run the Release workflow from main or push an approved release tag. Unreleased builds display `0.0.0-dev`, never a fabricated published version.

## Decide the version

Review published releases, Git tags and changes since the last stable release. A patch is a backwards-compatible fix (0.6.0 → 0.6.1); a minor adds compatible functionality (0.6.0 → 0.7.0); a major introduces a breaking change (0.6.0 → 1.0.0). Apply the highest increment, especially with mixed features and fixes. An optional prerelease like `v0.7.0-rc.1` tests a candidate without changing stable floating tags. The release tag must have a SemVer 2.0.0 core and optional valid prerelease. Build-metadata suffixes (`+build`) aren't supported in release tags because Docker exact tags cannot contain `+`.

The existing `v0.6.0` GitHub release and historical Docker tag `v0.6.0` remain unchanged. Future exact Docker tags omit the Git tag's leading `v`.

## One-time repository setup

- Public Docker Hub repository `rootiovo/endpoint` (existing); repository variable `DOCKERHUB_IMAGE=rootiovo/endpoint`.
- Repository secrets `DOCKERHUB_USERNAME` and `DOCKERHUB_TOKEN`: access token with permission to publish to that repo. Never put credentials in source.
- On Docker Hub enable specific immutable tags for **exact versions** (and preserve historic versioned tags). Leave aliases mutable. Example immutable-tag regex: `^v?[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$`. This is an essential second line of defense against simultaneous external pushes.
- Protect main with PR review and required CI checks. Use publishing permissions scoped to the release job. Restrict who can create release tags; tag only reviewed main commits.

## Request a release

Ask the assistant to “Release Endpoint”. It checks the current published version, reviews commits and PRs, chooses the highest applicable SemVer increment, prepares changelog and release notes, tests the reviewed source, tags it on main, monitors release execution, and verifies GitHub/Docker Hub results. An explicit release request authorizes routine release operations, not destructive cleanup or incompatible upgrades without clarification.

## Release with GitHub Actions

After the version's changelog PR is merged and CI is green, open **Actions → Release → Run workflow**. Select the `main` branch and enter the exact tag, e.g. `v0.7.0`. This runs the full test suite against that commit. If the tag already exists it must point to that same commit; otherwise the workflow creates an annotated tag after tests pass, without moving any existing tag. It publishes Docker images and verifies the clean installation before creating the GitHub release. An action-created tag does not trigger another workflow run. If main advances while a new release is being validated, publication stops safely; review the new main before dispatching again. Re-run failed jobs to resume the same release.

## Manual release

Update CHANGELOG.md via a PR, moving the relevant Unreleased entries into the intended version section. Get green CI and merge. Confirm the exact target in main:

```bash
git fetch --tags origin
git switch main
git pull --ff-only origin main
git log --oneline v0.6.0..HEAD   # substitute the latest published tag
git status --short
git tag -a v0.7.0 -m "Endpoint 0.7.0"
git push origin v0.7.0
```

For a candidate, use e.g. `v0.7.0-rc.1` instead. Never move/delete a public release tag. A tag on a commit outside main's history or an invalid release version fails before publication.

GitHub Actions **Release** validates the tag and ancestry, invokes the same required CI for that exact commit, builds linux/amd64 and linux/arm64 images with version/commit/source/license/description OCI metadata, publishes the exact Docker version, pulls it anonymously and smoke-tests a fresh PostgreSQL installation. Stable releases then advance only applicable forward-moving minor, major and latest aliases. Candidates publish only the exact prerelease image. GitHub release creation (generated PR notes and version-pinned Compose bundle) follows successful image verification. No Render or other external deployment is triggered.

Verify:

```bash
gh run list --workflow release.yml
gh release view v0.7.0
docker buildx imagetools inspect rootiovo/endpoint:0.7.0
docker pull rootiovo/endpoint:0.7.0
```

For transient failures, re-run failed jobs. The workflow refuses a same-version image with different commit/version labels; a matching already published exact image is reused and verified, never rebuilt/overwritten. Aliases are checked before promotion; serialize releases and do not push aliases manually. Fix content defects on main and release a new version. Never retag or overwrite an exact release.

## Upgrade or rollback

Download the matching release's Compose bundle. Back up PostgreSQL *and* data-protection key volumes, preserve the chosen password/host allowlist, and change `ENDPOINT_IMAGE` to the intended exact tag before `docker compose pull && docker compose up -d`. Data migrations run automatically. Rollback to an older image only if its schema is compatible; otherwise restore a pre-upgrade backup and matching key volume. Do not delete volumes as a troubleshooting step. See [README](README.md#run-locally-with-docker-no-source-checkout).
