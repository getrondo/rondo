import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const check = fileURLToPath(new URL('../check-catalogs.sh', import.meta.url));

test.each(['success', 'failure', 'INT', 'TERM'])('catalog check preserves local translations on %s', outcome => {
    const cwd = mkdtempSync(join(tmpdir(), 'rondo-catalogs-'));
    const app = join(cwd, 'apps/web-app');
    try {
        mkdirSync(join(app, 'src/landing'), { recursive: true });
        mkdirSync(join(app, 'locales'));
        writeFileSync(join(app, 'lingui.config.ts'), '');
        writeFileSync(join(app, 'package.json'), '{}');
        const translation = join(app, 'locales/draft.po');
        writeFileSync(translation, 'draft');
        writeFileSync(
            join(cwd, 'bun'),
            `#!/bin/sh
case "$OUTCOME" in
    success) exit 0 ;;
    failure) echo modified > locales/draft.po; exit 2 ;;
    *) kill -"$OUTCOME" "$CHECK_PID"; exit 1 ;;
esac
`,
            { mode: 0o755 }
        );
        const result = spawnSync('/bin/sh', ['-c', 'export CHECK_PID=$$; . "$1"', 'check', check], {
            cwd,
            env: { PATH: `${cwd}:/usr/bin:/bin`, OUTCOME: outcome }
        });
        expect(result.status).toBe({ success: 0, failure: 2, INT: 1, TERM: 1 }[outcome]);
        expect(readFileSync(translation, 'utf8')).toBe('draft');
        expect(readdirSync(app).filter(file => file.startsWith('.catalog-check.'))).toEqual([]);
    } finally {
        rmSync(cwd, { recursive: true, force: true });
    }
});
