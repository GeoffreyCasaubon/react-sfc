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

For each `@g-casau/rsfc-*` package this workflow will stage, set up [npm
Trusted Publishing](https://docs.npmjs.com/trusted-publishers/):

- Owner: `GeoffreyCasaubon`
- Repository: `react-sfc`
- Workflow: `release.yml`
- Environment: `npm-release`
- Permission: staging only. Do not enable direct publishing or dist-tag edits.

Create the `npm-release` environment in GitHub and restrict it to `main`;
consider adding required reviewers. npm requires a new trust configuration
to be used successfully within two days. Configure it when ready to stage.

For the first release of Prettier and Oxlint, run **Release** on the merged
version commit with **stage** unchecked. Download and extract its
`rsfc-npm-packages` artifact. With npm 11.21.3 or later and your own npm
maintainer account, run from the extracted directory:

```sh
npm login --registry=https://registry.npmjs.org
npm stage publish ./g-casau-rsfc-prettier-plugin-0.1.0.tgz --access public --registry=https://registry.npmjs.org
npm stage publish ./g-casau-rsfc-oxlint-0.1.0.tgz --access public --registry=https://registry.npmjs.org
```

Check that **both exact versions** appear in your npm staging list and leave
them pending. Staging a new name can create a public placeholder
(`0.0.0-stage`); see [npm's staged publishing docs](https://docs.npmjs.com/staged-publishing/).
For this release, only the other five packages need Trusted Publishing set up.
Configure Trusted Publishing for the two plugins when preparing their next
release, and leave the local-staging checkbox off for normal releases.

## 3. Stage and approve

After the reviewed version PR is on `main`, run **Release** there with
**stage** checked and enter the exact reviewed commit SHA. The job re-runs the
tests, rejects pending Changesets, skips versions already public, and uses GitHub
OIDC to stage the remaining tarballs without a stored npm token. Check
**plugins_staged_locally** only after verifying both plugins' exact versions
are pending on npm. That tells the workflow not to submit either plugin again.
Do not check this box to skip an unrelated or missing package.

Review and approve them on npm with 2FA to make them public. Approve core
before the packages that depend on it. If a run fails after staging some
packages, inspect the staged entries in npm before retrying; subsequent
runs skip public versions, not drafts pending approval.
