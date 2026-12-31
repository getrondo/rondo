import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const workflow = Bun.YAML.parse(readFileSync(new URL('../../.github/workflows/release.yml', import.meta.url), 'utf8'));
const deploy = workflow.jobs.deploy.steps[0].run;
const release = 'a'.repeat(40);
const production = { id: 21, sha: release, environment: 'Production', creator: { login: 'vercel[bot]' } };
const preview = { ...production, id: 22, environment: 'Preview' };

const simulate = ({ deployments = [production], state = 'success', branch = 'previous' } = {}) =>
    spawnSync(
        '/bin/bash',
        [
            '-c',
            `
        moved=false
        sleep() { :; }
        jq() { "$JQ" "$@"; }
        gh() {
            case "$*" in
                "api repos/example/repo/git/ref/heads/production --jq .object.sha")
                    if [[ "$BRANCH" == retry || ( "$moved" == true && "$BRANCH" != replaced ) ]]; then
                        echo "$RELEASE_SHA"
                    else
                        echo previous
                    fi ;;
                "api -X PATCH repos/example/repo/git/refs/heads/production -f sha=$RELEASE_SHA -F force=false --silent")
                    [[ "$BRANCH" != rejected ]] || return 1
                    echo promoted
                    moved=true ;;
                "api repos/example/repo/deployments?sha=$RELEASE_SHA&environment=Production&per_page=100")
                    echo "$DEPLOYMENTS" ;;
                "api repos/example/repo/deployments/21/statuses?per_page=1 --jq "*)
                    echo "$STATE" ;;
                "api repos/example/repo/deployments/"*"/statuses?per_page=1 --jq "*)
                    echo success ;;
                *) exit 99 ;;
            esac
        }
        ${deploy}
    `
        ],
        {
            encoding: 'utf8',
            env: {
                PATH: '',
                JQ: Bun.which('jq'),
                GITHUB_REPOSITORY: 'example/repo',
                RELEASE_SHA: release,
                BRANCH: branch,
                DEPLOYMENTS: JSON.stringify(deployments),
                STATE: state
            }
        }
    );

test('promotes only by fast-forward and accepts Vercel Production success', () => {
    const result = simulate();
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('promoted');
});

test('retry verifies an already promoted release without another write', () => {
    const result = simulate({ branch: 'retry' });
    expect(result.status).toBe(0);
    expect(result.stdout).not.toContain('promoted');
});

test.each(['rejected', 'replaced'])('fails closed on a %s branch update', branch => {
    expect(simulate({ branch }).status).toBe(1);
});

test.each(['failure', 'error'])('fails immediately on a production %s even with an older success', state => {
    const result = simulate({ deployments: [production, { ...production, id: 20 }], state });
    expect(result.status).toBe(1);
    expect(result.stdout).toContain(`deployment 21, attempt 1: ${state}`);
    expect(result.stdout).not.toContain('Timed out');
});

test('a late preview success cannot mask production failure', () => {
    const result = simulate({ deployments: [preview, production], state: 'failure' });
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('deployment 21, attempt 1: failure');
});

test('a retry with only a preview times out without moving the branch', () => {
    const result = simulate({ branch: 'retry', deployments: [preview] });
    expect(result.status).toBe(1);
    expect(result.stdout).not.toContain('promoted');
    expect(result.stdout).toContain('Timed out');
});

test('ignores a success from another provider or release', () => {
    const result = simulate({
        deployments: [
            { ...production, id: 24, creator: { login: 'other' } },
            { ...production, id: 23, sha: 'b'.repeat(40) }
        ]
    });
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('Timed out');
});
