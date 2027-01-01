import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { PersonIdSchema, SessionStatusEnum, type SessionIdType, type PersonIdType, type DraftStateSchema } from '@rondo/contracts';
import {
    toShortId,
    TelegramAccountService,
    type TeamInputsInterface,
    movePlayers,
    teamIndexOf,
    TeamInputService,
    syncByAdmin,
    goalkeepersOf,
    SignupService,
    playersOf,
    rebalanced,
    undo,
    withChange,
    TeamDraftService,
    LineupPasteService,
    SeatService
} from '@rondo/core';
import { escapeHtml } from '@rondo/telegram';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { fromShortId } from '../../@generic/util/from-short-id.util.ts';
import { editorScreen } from '../screen/editor.screen.ts';
import { fullAsk } from '../screen/full-ask.screen.ts';
import { joinersScreen } from '../screen/joiners.screen.ts';
import { editTeams } from '../util/edit-teams.util.ts';
import { placeGuests } from '../util/place-guests.util.ts';
import { teamsText } from '../util/teams-text.util.ts';

import { TeamViewService } from './team-view.service.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { TeamsTapInterface } from '../../@generic/interface/teams-tap.interface.ts';

interface ChangeContext {
    readonly user: MenuUserInterface;
    readonly tap: TeamsTapInterface;
    readonly inputs: TeamInputsInterface;
    readonly actorPersonId: PersonIdType | null;
}

const rosterChange = (context: ChangeContext) => ({
    communityId: context.user.communityId,
    sessionId: context.tap.sessionId,
    actorPersonId: context.actorPersonId
});

export class TeamRosterService extends Context.Service<TeamRosterService>()('@rondo/bot/TeamRosterService', {
    make: Effect.gen(function* () {
        const teamInputService = yield* TeamInputService;
        const signupService = yield* SignupService;
        const teamDraftService = yield* TeamDraftService;
        const lineupPasteService = yield* LineupPasteService;
        const seatService = yield* SeatService;
        const telegramAccountService = yield* TelegramAccountService;
        const { loadView, showTeams } = yield* TeamViewService;

        const afterRoster = Effect.fn('TeamRosterService.afterRoster')(function* (
            context: ChangeContext,
            state: typeof DraftStateSchema.Type,
            place: (synced: typeof DraftStateSchema.Type, inputs: TeamInputsInterface) => typeof DraftStateSchema.Type
        ) {
            const inputs = yield* teamInputService.load(context.user.communityId, context.tap.sessionId);
            const synced = syncByAdmin(
                state,
                inputs.members.map(member => member.personId),
                goalkeepersOf(inputs)
            );
            return place(synced, inputs);
        });

        const undoChange = Effect.fn('TeamRosterService.undoChange')(function* (
            context: ChangeContext,
            state: typeof DraftStateSchema.Type
        ) {
            const previous = undo(state);
            const inverse = state.history[0]?.roster;
            if (inverse?._tag === 'attendance') {
                yield* signupService.toggleNoShow(rosterChange(context), inverse.personId);
                return previous;
            }
            if (isDefined(inverse)) {
                yield* signupService.undoRoster(rosterChange(context), { ...inverse, kind: inverse._tag });
                return yield* afterRoster(context, previous, (synced, inputs) => {
                    const restored = isNotEmptyArray(synced.pending) ? rebalanced(inputs, synced) : synced;
                    return { ...restored, history: previous.history };
                });
            }
            return syncByAdmin(
                previous,
                context.inputs.members.map(member => member.personId)
            );
        });

        const rosterTransform = Effect.fn('TeamRosterService.rosterTransform')(function* (
            context: ChangeContext,
            state: typeof DraftStateSchema.Type
        ) {
            const { tap } = context;
            const players = playersOf(state);
            const first = players[Number(tap.args[0])];

            switch (tap.op) {
                case 'u': {
                    return yield* undoChange(context, state);
                }
                case 'P': {
                    const host = first ?? null;
                    const added = yield* signupService.addGuests(rosterChange(context), {
                        hostPersonId: host,
                        count: Number(tap.args[1]),
                        name: null,
                        isOverLimit: tap.args[2] === '1'
                    });
                    return yield* afterRoster(context, state, synced => placeGuests(state, synced, { added, host }));
                }
                case 'R':
                case 'o': {
                    if (!isDefined(first)) {
                        return state;
                    }
                    if (tap.op === 'o' && context.inputs.game.status === SessionStatusEnum.PLAYED) {
                        yield* signupService.toggleNoShow(rosterChange(context), first);

                        return withChange(state, { roster: { _tag: 'attendance', personId: first } });
                    }

                    if (tap.op === 'o' && context.user.now < context.inputs.game.startsAt) {
                        return state;
                    }
                    const team = teamIndexOf(state, first);
                    const removed = yield* signupService.remove(rosterChange(context), {
                        personId: first,
                        withGuests: tap.args[1] === '1',
                        isNoShow: tap.op === 'o'
                    });
                    const promoted = removed.promoted.map(entry => entry.personId);

                    const placed = yield* afterRoster(context, state, (synced, inputs) =>
                        isNotEmptyArray(promoted) && team >= 0 ? movePlayers(synced, promoted, team) : rebalanced(inputs, synced)
                    );
                    return tap.op === 'o'
                        ? {
                              ...placed,
                              left: state.left,
                              history: withChange(state, {
                                  roster: { _tag: 'no_show', personId: first, promoted: promoted[0], version: removed.version }
                              }).history
                          }
                        : placed;
                }
                case 'J': {
                    const personId = fromShortId(tap.args[0] ?? '', PersonIdSchema);
                    yield* signupService.join(rosterChange(context), isDefined(personId) ? [personId] : [], tap.args[1] === '1');

                    return yield* afterRoster(context, state, (synced, inputs) => rebalanced(inputs, synced));
                }
                default: {
                    return state;
                }
            }
        });

        const applyChange = Effect.fn('TeamRosterService.applyChange')(function* (context: ChangeContext) {
            return yield* teamDraftService.change(
                {
                    sessionId: context.tap.sessionId,
                    version: context.tap.version,
                    key: `${context.user.tgUserId}:${context.tap.op}:${context.tap.args.join(':')}`,
                    actorPersonId: context.actorPersonId
                },
                state => {
                    const edited = editTeams(state, context.inputs, context.tap);
                    return isDefined(edited) ? Effect.succeed(edited) : rosterTransform(context, state);
                }
            );
        });

        // A name typed after «Інший» means a member when it matches one: joined (or asked about a full game), several are offered
        const joinTyped = Effect.fn('TeamRosterService.joinTyped')(function* (
            user: MenuUserInterface,
            sessionId: SessionIdType,
            name: string
        ) {
            const found = yield* lineupPasteService.lookupName(user.communityId, sessionId, name);
            const playing = found.find(entry => entry.isPlaying);
            const [only] = found;

            if (!isDefined(only)) {
                return false;
            }

            const view = yield* loadView(user, sessionId);

            if (isDefined(playing) || found.length > 1) {
                const notes = isDefined(playing) ? [teamsText(user.locale, 'alreadyIn', { name: escapeHtml(playing.displayName) })] : [];
                const screen = isDefined(playing) ? editorScreen(user, { ...view, notes }) : joinersScreen(user, view, found);
                yield* showTeams(user, null, { sessionId, screen });

                return true;
            }

            const taken = yield* seatService.taken(sessionId);
            const limit = view.inputs.game.capacityMax;

            if (isDefined(limit) && taken + 1 > limit) {
                const args = [toShortId(only.personId)];
                yield* showTeams(user, null, {
                    sessionId,
                    screen: fullAsk(user, view, { who: only.displayName, taken, limit, op: 'J', args })
                });

                return true;
            }

            const actorPersonId = yield* telegramAccountService.personIdOf(user.tgUserId);
            yield* signupService.join({ communityId: user.communityId, sessionId, actorPersonId }, [only.personId]);
            const inputs = yield* teamInputService.load(user.communityId, sessionId);
            const roster = inputs.members.map(member => member.personId);
            yield* teamDraftService.change(
                { sessionId, version: view.row.version, key: `${user.tgUserId}:join:${view.row.version}`, actorPersonId },
                state => Effect.succeed(rebalanced(inputs, syncByAdmin(state, roster, goalkeepersOf(inputs))))
            );
            const fresh = yield* loadView(user, sessionId, {
                notes: [teamsText(user.locale, 'guestsAdded', { names: escapeHtml(only.displayName) })]
            });
            yield* showTeams(user, null, { sessionId, screen: editorScreen(user, fresh) });

            return true;
        });

        return { applyChange, joinTyped };
    })
}) {
    static readonly layer = Layer.effect(TeamRosterService, TeamRosterService.make);
}
