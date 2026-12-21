# Releasing RSFC

Versioning and npm staging are separate. Merging to `main` never publishes or
stages an npm package. No `NPM_TOKEN` or repository-wide permission for Actions to
create and approve pull requests is needed.

## 1. Prepare and review versions

On a branch from current `main`, run `pnpm install --frozen-lockfile` and
`pnpm version-packages`. Open a normal pull request for the changed versions,
changelogs and consumed Changesets. Review the exact diff and CI before merging.
The private VS Code extension also gets a version, but is not sent to npm;
Marketplace publication is separate.

The **Release** workflow runs check-and-pack on changes to the workflow or its
scripts. You can also run it manually on `main` with **stage** unchecked to
test and download the reviewed package tarballs. In check mode any pending
Changesets are applied in the runner only. No credentials or npm writes are used.

## 2. Configure npm Trusted Publishing (once per package)

For each existing public `@g-casau/rsfc-*` package, set up [npm Trusted
Publishing](https://docs.npmjs.com/trusted-publishers/) for this GitHub workflow:

- Owner: `GeoffreyCasaubon`
- Repository: `react-sfc`
- Workflow: `release.yml`
- Environment: `npm-release`
- Permission: staging only. Do not enable direct publishing or dist-tag edits.

Create the `npm-release` environment in GitHub and restrict it to `main`;
consider adding required reviewers. npm requires a new trust configuration
to be used successfully within two days. Configure it when ready to stage.

If a new package has no npm entry yet, a maintainer must bootstrap it before
using Trusted Publishing. Download the verified tarball from the workflow's
artifact, sign in to npm locally with your own account and 2FA, and follow
[npm's first-stage and approval procedure](https://docs.npmjs.com/staged-publishing/).
For the current release, that applies to the Prettier and Oxlint packages if
they are not already registered. Staging a new name may create a placeholder
visible on npm; do not do it just to test access.

## 3. Stage and approve

After the reviewed version PR is on `main`, run **Release** there with
**stage** checked and enter the exact reviewed commit SHA. The job re-runs the
tests, rejects pending Changesets, skips versions already public, and uses GitHub
OIDC to stage the remaining tarballs without a stored npm token.

Review and approve them on npm with 2FA to make them public. Approve core
before the packages that depend on it. If a run fails after staging some
packages, inspect the staged entries in npm before retrying; subsequent
runs skip public versions, not drafts pending approval.
