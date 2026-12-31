import * as NodeRuntime from '@effect/platform-node/NodeRuntime';
import * as NodeServices from '@effect/platform-node/NodeServices';
import { CoreLayer } from '@rondo/core';
import { DbService } from '@rondo/db';
import * as Config from 'effect/Config';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { OperatorFileService } from '../src/@generic/service/operator-file.service.ts';
import { ApprovalService } from '../src/approval/service/approval.service.ts';
import { GameDecisionService } from '../src/approval/service/game-decision.service.ts';
import { parseApprovals } from '../src/approval/util/parse-approvals.util.ts';
import { parseGameDecisions } from '../src/approval/util/parse-game-decisions.util.ts';

const decidedAt = Config.String('RONDO_APPROVALS_DECIDED_AT').pipe(Effect.map(value => DateTime.toDate(DateTime.makeUnsafe(value))));

const program = Effect.gen(function* () {
    const approvalService = yield* ApprovalService;
    const gameDecisionService = yield* GameDecisionService;
    const operatorFileService = yield* OperatorFileService;

    const file = yield* Config.String('RONDO_APPROVALS_FILE').pipe(Effect.flatMap(path => operatorFileService.readPrivateFile(path)));
    const config = yield* Config.String('RONDO_COMMUNITY_CONFIG').pipe(Effect.flatMap(path => operatorFileService.readConfig(path)));
    const content = yield* Config.Literals(['links', 'games'], 'RONDO_APPROVALS_CONTENT').pipe(Config.withDefault('links' as const));
    const mode = yield* Config.Literals(['load', 'compare'], 'RONDO_APPROVALS_MODE');
    const { slug } = config;

    if (content === 'games') {
        const decisions = yield* parseGameDecisions(file);

        if (mode === 'load') {
            const loaded = yield* gameDecisionService.loadGameDecisions({ slug, decisions, decidedAt: yield* decidedAt });
            yield* Effect.logInfo('Game decisions loaded', loaded);
        }

        const compared = yield* gameDecisionService.compareGameDecisions(slug, decisions);

        return yield* Effect.logInfo('Game decisions compared', compared);
    }

    const rows = yield* parseApprovals(file, config);

    if (mode === 'load') {
        const loaded = yield* approvalService.loadApprovals({ slug, rows, decidedAt: yield* decidedAt });
        yield* Effect.logInfo('Approvals loaded', loaded);
    }

    const compared = yield* approvalService.compareApprovals(slug, rows);

    return yield* Effect.logInfo('Approvals compared', compared);
});

const dependencies = Layer.merge(NodeServices.layer, CoreLayer.pipe(Layer.provideMerge(DbService.layer)));
const services = Layer.mergeAll(OperatorFileService.layer, ApprovalService.layer, GameDecisionService.layer).pipe(
    Layer.provide(dependencies)
);

NodeRuntime.runMain(program.pipe(Effect.provide(services)));
