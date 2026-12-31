# Dependency maintenance

Captain Patch maintains the regular dependency PR on `captainpatch/updates/main`
and requests native auto-merge. The repository owns its generated distribution.
The required `JWT Action required checks` gate passes only when the Node matrix,
runtime tests and committed distribution check all pass.

For a non-draft Captain Patch PR from that branch in this repository, the runtime
job tests the freshly built action with an ephemeral key. If the bundle differs,
the original gate stays red. A separate workflow on the default branch confirms
that the PR contains only Captain Patch commits on the current main revision,
that the supported builds and runtime passed and only the committed distribution
check failed. It reads the artifact for that run, attempt, base and head. It
never executes PR code. Immediately before writing, it checks the open PR and
both revisions again. The atomic commit only updates `dist/index.js` and
`dist/licenses.txt`.

Configure a dedicated GitHub App installed only on this repository with
Contents write and Pull requests read. Give it no branch protection bypass.
Set the repository variable `DISTRIBUTION_APP_CLIENT_ID` to its client ID.
Use workload identity federation with a policy restricted to this repository,
the `workflow_run` event, and
`fluxzero-io/fluxzero-jwt-action/.github/workflows/commit-distribution.yml@refs/heads/main`.
Only the writer requests an installation token through OIDC. No private key
is stored in the repository.
The installation token is scoped to this repository. Choosing an App for
the commit allows [normal PR verification on the new revision](https://docs.github.com/en/actions/concepts/security/github_token).
Native auto-merge still requires that verification. Updates with an unchanged
bundle skip the writer. Runs awaiting approval before this workflow was
installed are unaffected.

Build the committed distribution with Node 26. The supported action runtime
remains `node24`; Node 20 in CI is legacy coverage only. Keep `@types/node` on
the current 24 line so the compiler cannot silently approve newer runtime APIs.

TypeScript stays on 6.0.x while typescript-eslint requires `>=4.8.4 <6.1.0`.
Reassess the exclusion when the parser supports newer compilers; do not bypass
its peer dependencies with force or legacy-peer-deps.

Releases remain explicit `vX.Y.Z` tags. The tag workflow verifies the complete
matrix, actual action runtime and committed distribution before moving `vX` and
publishing the release. Dependency merges do not create release tags.
