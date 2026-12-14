# Dependency maintenance

Captain Patch maintains the regular dependency PR on `captainpatch/updates/main`
and requests native auto-merge. The repository owns its generated distribution.
The required `JWT Action required checks` gate passes only when the Node matrix,
runtime tests and committed distribution check all pass.

For a non-draft Captain Patch PR from that branch in this repository, the runtime
job tests the freshly built action with an ephemeral key. If the bundle differs,
the original gate stays red. Once the matrix and runtime tests pass, a separate
job downloads the tested files from that run. It never checks out the PR or
executes its code. It verifies the open PR and base revision and uses an atomic
head check to commit only `dist/index.js` and `dist/licenses.txt`.

The writer uses the repository workflow token. [GitHub requires a maintainer
to approve the resulting pull request workflow](https://docs.github.com/en/actions/concepts/security/github_token).
Review the generated commit and approve the workflow on the PR. The full checks
then run again on that revision. Native auto-merge can proceed once they pass.
A standalone workflow dispatch does not satisfy this PR check. Updates that
leave the distribution unchanged need no extra commit or workflow approval.

Build the committed distribution with Node 26. The supported action runtime
remains `node24`; Node 20 in CI is legacy coverage only. Keep `@types/node` on
the current 24 line so the compiler cannot silently approve newer runtime APIs.

TypeScript stays on 6.0.x while typescript-eslint requires `>=4.8.4 <6.1.0`.
Reassess the exclusion when the parser supports newer compilers; do not bypass
its peer dependencies with force or legacy-peer-deps.

Releases remain explicit `vX.Y.Z` tags. The tag workflow verifies the complete
matrix, actual action runtime and committed distribution before moving `vX` and
publishing the release. Dependency merges do not create release tags.
