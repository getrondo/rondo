import { describe, expect, it } from '@effect/vitest';
import { LocaleEnum } from '@rondo/contracts';
import { testId } from '@rondo/contracts/testing';

import { buildSystemPrompt } from '../../src/assistant/prompt/build-system.prompt.ts';

describe('system prompt', () => {
    const context = {
        communityName: 'Vienna FC',
        timezone: 'Europe/Vienna',
        today: '2026-12-04',
        weekday: 'Friday',
        locale: LocaleEnum.UK,
        adminName: 'Alex',
        adminPersonId: testId.person('person-1')
    } as const;

    it('carries the community, admin and date context', () => {
        const prompt = buildSystemPrompt(context);

        expect(prompt).toContain('"Vienna FC"');
        expect(prompt).toContain('(Alex)');
        expect(prompt).toContain('own player record is person-1');
        expect(prompt).toContain('similar nicknames can be different people');
        expect(prompt).toContain('Polls and squads are separate data points');
        expect(prompt).toContain('Never add these numbers together');
        expect(prompt).toContain('coverageText');
        expect(prompt).toContain('Friday 2026-12-04 (time zone Europe/Vienna)');
    });

    it('answers in the admin locale', () => {
        expect(buildSystemPrompt(context)).toContain('Always answer in Ukrainian');
        expect(buildSystemPrompt({ ...context, locale: LocaleEnum.DE })).toContain('Always answer in German');
        expect(buildSystemPrompt({ ...context, locale: LocaleEnum.EN })).toContain('Always answer in English');
        expect(buildSystemPrompt(context)).toContain('never in russian');
    });
});
