import fs from 'node:fs/promises';
import path from 'node:path';

const branch = 'captainpatch/updates/main';
const bot = 'captain-patch[bot]';

async function currentPull(github, context) {
    const {workflow_run: run, repository} = context.payload;
    const [expected] = run.pull_requests;
    if (run.path !== '.github/workflows/build-and-push.yml' || run.event !== 'pull_request' ||
        run.conclusion !== 'failure' || run.actor.login !== bot || run.head_branch !== branch ||
        run.head_repository?.id !== repository.id || run.pull_requests.length !== 1 ||
        expected.head.repo?.id !== repository.id || expected.base.repo?.id !== repository.id ||
        expected.head.ref !== branch || expected.base.ref !== 'main' || expected.head.sha !== run.head_sha) return;
    const {data: pr} = await github.rest.pulls.get({...context.repo, pull_number: expected.number});
    if (pr.state !== 'open' || pr.draft || pr.user.login !== bot ||
        pr.head.repo?.id !== repository.id || pr.head.ref !== branch || pr.head.sha !== run.head_sha ||
        pr.base.ref !== 'main' || pr.base.sha !== expected.base.sha) return;
    const {data: main} = await github.rest.git.getRef({...context.repo, ref: 'heads/main'});
    if (main.object.sha === pr.base.sha) return pr;
}

async function qualify(github, context) {
    const pr = await currentPull(github, context);
    if (!pr) return;
    const commits = await github.paginate(github.rest.pulls.listCommits, {
        ...context.repo, pull_number: pr.number, per_page: 100
    });
    if (!commits.length || commits.length !== pr.commits || commits.at(-1).sha !== pr.head.sha ||
        !commits.every(commit => commit.author?.login === bot)) return;

    const run = context.payload.workflow_run;
    const {data} = await github.rest.actions.listJobsForWorkflowRunAttempt({
        ...context.repo, run_id: run.id, attempt_number: run.run_attempt, per_page: 100
    });
    const gate = data.jobs.find(job => job.name === 'JWT Action required checks');
    for (const name of ['verify (20)', 'verify (24)', 'verify (26)', 'Action runtime / token-mode']) {
        if (!data.jobs.some(job => job.name === name && job.conclusion === 'success')) return;
    }
    if (!gate || gate.conclusion !== 'failure' || data.jobs.length !== data.total_count ||
        !data.jobs.every(job => job.head_sha === run.head_sha && (job === gate || job.conclusion === 'success')) ||
        !gate.steps.some(step => step.name === 'Require all supported builds and the actual action runtime' &&
            step.conclusion === 'success') ||
        !gate.steps.some(step => step.name === 'Require committed distribution' && step.conclusion === 'failure')) return;
    return 'jwt-action-distribution-' + run.run_attempt + '-' + pr.base.sha + '-' + pr.head.sha;
}

async function commit(github, context, directory) {
    const additions = [];
    for (const name of ['index.js', 'licenses.txt']) {
        const file = path.join(directory, name);
        const stat = await fs.lstat(file);
        if (!stat.isFile() || !stat.size || stat.size > 10 * 1024 * 1024) {
            throw new Error('Invalid distribution file: ' + name);
        }
        additions.push({path: 'dist/' + name, contents: await fs.readFile(file, 'base64')});
    }
    const pr = await currentPull(github, context);
    if (!pr) throw new Error('The tested pull request changed.');
    await github.graphql(`
      mutation ($input: CreateCommitOnBranchInput!) {
        createCommitOnBranch(input: $input) { commit { oid } }
      }`, {input: {
        branch: {repositoryNameWithOwner: context.payload.repository.full_name, branchName: branch},
        expectedHeadOid: pr.head.sha,
        message: {headline: 'build(dist): refresh the tested action bundle'},
        fileChanges: {additions}
    }});
}

export {qualify, commit};
