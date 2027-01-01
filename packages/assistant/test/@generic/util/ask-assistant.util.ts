import { type CommunityIdType, LocaleEnum } from '@rondo/contracts';
import { testId } from '@rondo/contracts/testing';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { AssistantService } from '../../../src/index.ts';
import { AssistantTestLayer } from '../../../src/testing.ts';

import type { LanguageModel } from 'ai';

export const askAssistant = Effect.fn('Testing.askAssistant')(function* (communityId: CommunityIdType, model: LanguageModel) {
    const services = yield* Layer.build(AssistantTestLayer(model));
    const assistant = yield* AssistantService.pipe(Effect.provide(services));

    return yield* assistant.run({
        communityId,
        tgUserId: 42n,
        locale: LocaleEnum.UK,
        userText: 'Test',
        prompt: {
            communityName: 'Test',
            timezone: 'Europe/Vienna',
            today: '2026-11-25',
            weekday: 'Wednesday',
            locale: LocaleEnum.UK,
            adminName: 'Admin',
            adminPersonId: testId.person('00000000-0000-7000-8000-000000000001')
        }
    });
});
