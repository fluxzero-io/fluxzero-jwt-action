import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {qualify, commit} from '../.github/scripts/distribution.mjs';

function example() {
    const repository = {id: 42, full_name: 'example/action'};
    const actor = {login: 'captain-patch[bot]'};
    const head = {repo: repository, ref: 'captainpatch/updates/main', sha: 'tested'};
    const base = {repo: repository, ref: 'main', sha: 'base'};
    const run = {
        event: 'pull_request', path: '.github/workflows/build-and-push.yml', actor,
        id: 501, run_attempt: 2, conclusion: 'failure', head_repository: repository,
        head_branch: head.ref, head_sha: head.sha, pull_requests: [{number: 12, head, base}]
    };
    const context = {payload: {repository, workflow_run: run}, repo: {owner: 'example', repo: 'action'}};
    const main = {object: {sha: base.sha}};
    const commits = [{sha: 'first', author: actor}, {sha: head.sha, author: actor}];
    const pr = {number: 12, commits: commits.length, state: 'open', draft: false, user: actor, head: {...head}, base: {...base}};
    const jobs = ['verify (20)', 'verify (24)', 'verify (26)', 'Action runtime / token-mode',
        'JWT Action required checks'].map(name => ({
        name, head_sha: head.sha, conclusion: name.startsWith('JWT') ? 'failure' : 'success'
    }));
    jobs.at(-1).steps = [
        {name: 'Require all supported builds and the actual action runtime', conclusion: 'success'},
        {name: 'Require committed distribution', conclusion: 'failure'}
    ];
    const writes = [];
    const github = {
        paginate: async (_, request) => {
            assert.equal(request.pull_number, 12);
            return commits;
        },
        rest: {
            git: {getRef: async request => {
                assert.equal(request.ref, 'heads/main');
                return {data: main};
            }},
            pulls: {get: async () => ({data: pr})},
            actions: {listJobsForWorkflowRunAttempt: async request => {
                assert.equal(request.run_id, 501);
                assert.equal(request.attempt_number, 2);
                return {data: {jobs, total_count: jobs.length}};
            }}
        },
        graphql: async (_, {input}) => writes.push(input)
    };
    return {github, context, pr, run, jobs, writes, main, commits};
}

test('only the tested bundle is written to the exact dependency head', async t => {
    const {github, context, pr, writes, main} = example();
    assert.equal(await qualify(github, context), 'jwt-action-distribution-2-base-tested');
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'distribution-'));
    t.after(() => fs.rm(dir, {recursive: true, force: true}));
    for (const name of ['index.js', 'licenses.txt', 'extra']) await fs.writeFile(path.join(dir, name), name);
    await commit(github, context, dir);
    assert.deepEqual(writes[0].branch, {repositoryNameWithOwner: 'example/action', branchName: pr.head.ref});
    assert.equal(writes[0].expectedHeadOid, 'tested');
    assert.deepEqual(writes[0].fileChanges.additions.map(entry => entry.path), ['dist/index.js', 'dist/licenses.txt']);
    pr.head.sha = 'later';
    await assert.rejects(commit(github, context, dir), /changed/);
    pr.head.sha = 'tested';
    main.object.sha = 'advanced';
    await assert.rejects(commit(github, context, dir), /changed/);
    main.object.sha = 'base';
    pr.base.sha = 'new-base';
    await assert.rejects(commit(github, context, dir), /changed/);
    assert.equal(writes.length, 1);
});

test('requires every supported Node build and the action runtime even if the gate step passed', async () => {
    for (const missing of ['verify (20)', 'verify (24)', 'verify (26)', 'Action runtime / token-mode']) {
        const {github, context, jobs} = example();
        jobs.splice(jobs.findIndex(job => job.name === missing), 1);
        assert.equal(await qualify(github, context), undefined, missing);
    }
});

test('rejects untrusted, incomplete or stale runs before authorizing a write', async () => {
    for (const change of [
        x => x.main.object.sha = 'advanced', x => x.commits[0].author = {login: 'someone'},
        x => x.commits[0].author = null, x => x.commits.shift(), x => x.commits[1].sha = 'later',
        x => x.run.pull_requests[0].head.ref = 'other',
        x => x.pr.draft = true, x => x.pr.state = 'closed',
        x => x.pr.user = {login: 'someone'}, x => x.run.head_repository = {id: 7},
        x => x.run.head_sha = 'other', x => x.run.pull_requests = [],
        x => x.run.event = 'push', x => x.pr.head.ref = 'other',
        x => x.jobs[4].steps[0].conclusion = 'failure', x => x.jobs[4].steps.pop(),
        x => x.jobs.pop(), x => x.jobs[0].conclusion = 'failure',
        x => x.jobs[3].conclusion = 'skipped', x => x.jobs[4].conclusion = 'success'
    ]) {
        const fixture = example();
        change(fixture);
        assert.equal(await qualify(fixture.github, fixture.context), undefined);
    }
});
