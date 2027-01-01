import { isNotEmptyString } from '@rnw-community/shared';
import { RankingEnum } from '@rondo/contracts';
import {
    ProposalService,
    VoteService,
    SeatService,
    LinkEvidenceService,
    SessionService,
    VenueService,
    ParticipationService,
    StatisticService,
    PersonService,
    coverageText,
    type DateRangeInterface
} from '@rondo/core';
import { DbService, AssistantRoleEnum } from '@rondo/db';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';

import { assistantModel } from '../../@generic/constant/assistant-model.constant.ts';
import { toolRuntime } from '../../@generic/runtime/tool.runtime.ts';
import { IsoDateSchema } from '../../@generic/schema/iso-date.schema.ts';
import { SessionReferenceSchema } from '../../@generic/schema/session-reference.schema.ts';
import { ToolPersonIdSchema } from '../../@generic/schema/tool-person-id.schema.ts';
import { AiGatewayService } from '../../@generic/service/ai-gateway.service.ts';
import { optionalNullable } from '../../@generic/util/optional-nullable.util.ts';
import { ConversationService } from '../../conversation/service/conversation.service.ts';
import { ToolProposalService } from '../../proposal/service/tool-proposal.service.ts';
import { buildSystemPrompt } from '../prompt/build-system.prompt.ts';

import type { ToolScopeInterface } from '../../@generic/interface/tool-scope.interface.ts';

interface AssistantRequest extends Pick<ToolScopeInterface, 'communityId' | 'tgUserId' | 'locale'> {
    readonly prompt: Parameters<typeof buildSystemPrompt>[0];
    readonly userText: string;
}

const Range = Schema.Struct({ from: IsoDateSchema, to: IsoDateSchema });
const Limit = optionalNullable(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 50 })));
export class AssistantService extends Context.Service<AssistantService>()('@rondo/assistant/AssistantService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;
        const pending = yield* ProposalService;
        const seatService = yield* SeatService;
        const voteService = yield* VoteService;
        const linkEvidenceService = yield* LinkEvidenceService;
        const personService = yield* PersonService;
        const participationService = yield* ParticipationService;
        const statisticService = yield* StatisticService;
        const sessionService = yield* SessionService;
        const venueService = yield* VenueService;
        const gateway = yield* AiGatewayService;
        const conversation = yield* ConversationService;
        const proposals = yield* ToolProposalService;

        const withCoverage = <Value, Failure>(
            scope: ToolScopeInterface,
            query: Effect.Effect<Value, Failure>,
            range?: DateRangeInterface
        ) =>
            Effect.all(
                {
                    result: query,
                    coverage: statisticService.coverage(scope.communityId, range)
                },
                { concurrency: 1 }
            ).pipe(Effect.map(({ result, coverage }) => ({ result, coverage, coverageText: coverageText(scope.locale, coverage) })));

        const readTools = (scope: ToolScopeInterface) => ({
            list_sessions: scope.tool({
                description: 'List games (sessions) between two dates with id, date, time, venue, status, capacity.',
                inputSchema: Range,
                execute: input => sessionService.list(scope.communityId, input)
            }),
            session_roster: scope.tool({
                description:
                    'Who signed up for a game. signups: via the bot poll, status in/out/waitlisted and role field/gk. votes: yes votes of all polls in time order, not proof of playing.',
                inputSchema: SessionReferenceSchema,
                execute: input =>
                    sessionService
                        .require(scope.communityId, input.sessionId)
                        .pipe(
                            Effect.andThen(
                                Effect.all(
                                    { signups: seatService.roster(input.sessionId), votes: voteService.signedUp(input.sessionId) },
                                    { concurrency: 1 }
                                )
                            )
                        )
            }),
            games_to_review: scope.tool({
                description: 'Games an admin must check because it is unclear whether they were played, with the reason.',
                inputSchema: Schema.Struct({}),
                execute: () => sessionService.toReview(scope.communityId)
            }),
            top_players: scope.tool({
                description:
                    'Players ranked by one data point in a date range. by: participation (default, distinct games with a yes vote), squads (named in a posted line-up) or attendance (recorded). Never add them.',
                inputSchema: Schema.Struct({
                    ...Range.fields,
                    by: optionalNullable(Schema.Literals(Object.values(RankingEnum))),
                    limit: Limit
                }),
                execute: input =>
                    withCoverage(
                        scope,
                        participationService.topPlayers(scope.communityId, input, {
                            by: input.by ?? RankingEnum.PARTICIPATION,
                            limit: input.limit ?? 10
                        }),
                        input
                    )
            }),
            inactive_players: scope.tool({
                description: 'Regular players (at least minGames games) who have not played since a date.',
                inputSchema: Schema.Struct({ notSince: IsoDateSchema, minGames: Schema.Int, limit: Limit }),
                execute: input =>
                    statisticService.inactivePlayers(scope.communityId, {
                        notSince: input.notSince,
                        minGames: input.minGames,
                        limit: input.limit ?? 20
                    })
            }),
            venue_usage: scope.tool({
                description: 'Games per venue in a date range, with played and cancelled counts.',
                inputSchema: Range,
                execute: input => statisticService.venueUsage(scope.communityId, input)
            }),
            community_summary: scope.tool({
                description: 'Totals for a date range: games, played, cancelled, distinct players, appearances.',
                inputSchema: Range,
                execute: input => withCoverage(scope, statisticService.summary(scope.communityId, input), input)
            }),
            search_people: scope.tool({
                description: 'Find players by name, nickname or Telegram username. Returns person ids, aliases and games played.',
                inputSchema: Schema.Struct({ query: Schema.String }),
                execute: input => personService.search(scope.communityId, input.query, 10)
            }),
            player_history: scope.tool({
                description:
                    'One player, total and per year, as separate data points: polls (unit polls: answered, participation yes with two or more answers, no, unreadable, reserve) and games (unit games: with a yes vote, named in a posted squad, yes and in squad, yes without any posted squad, yes but not in the posted squad, in squad without a vote or despite a no, attendance recorded). Also name and nicknames. Polls and games are different units.',
                inputSchema: Schema.Struct({ personId: ToolPersonIdSchema }),
                execute: input => withCoverage(scope, statisticService.playerHistory(scope.communityId, input.personId))
            }),
            unresolved_aliases: scope.tool({
                description:
                    'Line-up nicknames not yet confirmed as a known person, most frequent first. shared=true means several players use it. Useful to clean up duplicates.',
                inputSchema: Schema.Struct({ limit: Limit }),
                execute: input => personService.unresolvedAliases(scope.communityId, input.limit ?? 20)
            }),
            suggest_alias_links: scope.tool({
                description: 'Likely players for unlinked nicknames, from who voted in the same games. Never links anything by itself.',
                inputSchema: Schema.Struct({ limit: Limit }),
                execute: input => linkEvidenceService.suggest(scope.communityId, input.limit ?? 20)
            }),
            list_venues: scope.tool({
                description: 'Venues (fields) of the community with ids.',
                inputSchema: Schema.Struct({}),
                execute: () => venueService.list(scope.communityId)
            })
        });

        const generate = Effect.fn('AssistantService.generate')(
            function* (request: AssistantRequest) {
                const { communityId, tgUserId } = request;
                const history = yield* conversation.load(tgUserId);
                const tool = yield* toolRuntime(communityId);
                const scope: ToolScopeInterface = {
                    communityId,
                    tgUserId,
                    locale: request.locale,
                    timezone: request.prompt.timezone,
                    proposals: [],
                    tool
                };
                const text = yield* gateway.generate({
                    instructions: buildSystemPrompt(request.prompt),
                    messages: [...history, { role: AssistantRoleEnum.USER, content: request.userText }],
                    tools: { ...readTools(scope), ...proposals.tools(scope) },
                    maxOutputTokens: assistantModel.maxOutputTokens
                });

                return { text, staged: scope.proposals };
            },
            Effect.scoped,
            Effect.timeout('45 seconds')
        );

        const run = Effect.fn('AssistantService.run')(function* (request: AssistantRequest) {
            const { communityId, tgUserId } = request;
            const { text, staged } = yield* generate(request);
            const writes = staged.map(({ action, summary }) =>
                pending.propose({ communityId, tgUserId, action, summary }).pipe(Effect.map(actionId => ({ actionId, summary })))
            );
            const save = Effect.gen(function* () {
                const saved = yield* Effect.all(writes, { concurrency: 1 });
                yield* conversation.append(tgUserId, [
                    { role: AssistantRoleEnum.USER, content: request.userText },
                    { role: AssistantRoleEnum.ASSISTANT, content: isNotEmptyString(text) ? text : '…' }
                ]);

                return { text, proposals: saved };
            });

            // Once COMMIT starts, its outcome must decide the reply
            return yield* db.transaction(() => save.pipe(Effect.timeout('5 seconds')));
        });

        return { run };
    })
}) {
    static readonly layer = Layer.effect(AssistantService, AssistantService.make);
}
