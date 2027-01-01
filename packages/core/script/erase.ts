import * as NodeRuntime from '@effect/platform-node/NodeRuntime';
import { CommunityIdSchema, PersonIdSchema } from '@rondo/contracts';
import { DbService } from '@rondo/db';
import * as Config from 'effect/Config';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { CoreLayer } from '../src/core/layer/core.layer.ts';
import { ErasureService } from '../src/person/service/erasure.service.ts';

const program = Effect.gen(function* () {
    const erasureService = yield* ErasureService;

    const communityId = yield* Config.schema(CommunityIdSchema, 'RONDO_COMMUNITY_ID');
    const personId = yield* Config.schema(PersonIdSchema, 'RONDO_ERASE_PERSON_ID');
    const mode = yield* Config.Literals(['preview', 'erase'], 'RONDO_ERASE_MODE').pipe(Config.withDefault('preview' as const));
    const input = { communityId, personId };
    if (mode === 'preview') {
        const counts = yield* erasureService.preview(input);
        yield* Effect.logInfo('Preview, nothing was changed', counts);
        return;
    }

    const erased = yield* erasureService.erase(input);
    yield* Effect.logInfo('Person erased, the posts in Telegram follow within hours', erased);
});

NodeRuntime.runMain(program.pipe(Effect.provide(CoreLayer.pipe(Layer.provideMerge(DbService.layer)))));
