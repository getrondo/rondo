import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import {
    PersonIdSchema,
    SessionStatusEnum,
    SignupStatusEnum,
    type SessionIdType,
    type PersonIdType,
    type DraftStateSchema
} from '@rondo/contracts';
import {
    TelegramAccountService,
    type TeamInputsInterface,
    movePlayers,
    teamIndexOf,
    swapPlayers,
    TeamInputService,
    syncByAdmin,
    goalkeepersOf,
    SignupService,
    playersOf,
    rebalanced,
    toggleLock,
    toggleKeeper,
    undo,
    shuffled,
    nextVariant,
    freshState,
    badges,
    setColour,
    TeamDraftService,
    LineupPasteService,
    SeatService
} from '@rondo/core';
import { escapeHtml } from '@rondo/telegram';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { fromShortId } from '../../@generic/util/from-short-id.util.ts';
import { toShortId } from '../../@generic/util/to-short-id.util.ts';
import { editorScreen } from '../screen/editor.screen.ts';
import { fullAsk } from '../screen/full-ask.screen.ts';
import { joinersScreen } from '../screen/joiners.screen.ts';
import { hostGuestsInTeam } from '../util/host-guests-in-team.util.ts';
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

const swapOrPlace = (state: typeof DraftStateSchema.Type, first: PersonIdType, second: PersonIdType): typeof DraftStateSchema.Type => {
    if (state.pending.includes(first) && state.pending.includes(second)) {
        return state;
    }

    if (state.pending.includes(first)) {
        return movePlayers(state, [first], teamIndexOf(state, second));
    }

    return state.pending.includes(second) ? movePlayers(state, [second], teamIndexOf(state, first)) : swapPlayers(state, first, second);
};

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
            return yield* teamInputService.load(context.user.communityId, context.tap.sessionId).pipe(
                Effect.map(inputs => ({
                    ...place(
                        syncByAdmin(
                            state,
                            inputs.members.map(member => member.personId),
                            goalkeepersOf(inputs)
                        ),
                        inputs
                    )
                }))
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
                case 'P': {
                    const host = first ?? null;
                    const added = yield* signupService.addGuests(rosterChange(context), {
                        hostPersonId: host,
                        count: Number(tap.args[1]),
                        name: null,
                        isOverLimit: tap.args[2] === '1'
                    });
                    const seated = added.filter(guest => guest.status === SignupStatusEnum.IN).map(guest => guest.personId);

                    return yield* afterRoster(context, state, synced => {
                        const sizes = synced.teams.map(members => members.length);
                        const hostTeam = isDefined(host) ? teamIndexOf(synced, host) : -1;

                        return isNotEmptyArray(seated)
                            ? movePlayers(synced, seated, hostTeam >= 0 ? hostTeam : sizes.indexOf(Math.min(...sizes)))
                            : synced;
                    });
                }
                case 'R':
                case 'o': {
                    if (!isDefined(first)) {
                        return state;
                    }
                    if (tap.op === 'o' && context.inputs.game.status === SessionStatusEnum.PLAYED) {
                        yield* signupService.toggleNoShow(rosterChange(context), first);

                        // A new draft records this tap even though only attendance changed
                        return { ...state };
                    }

                    const team = teamIndexOf(state, first);
                    const removed = yield* signupService.remove(rosterChange(context), {
                        personId: first,
                        withGuests: tap.args[1] === '1',
                        isNoShow: tap.op === 'o'
                    });
                    const promoted = removed.promoted.map(entry => entry.personId);

                    return yield* afterRoster(context, state, (synced, inputs) =>
                        isNotEmptyArray(promoted) && team >= 0 ? movePlayers(synced, promoted, team) : rebalanced(inputs, synced)
                    );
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

        const transformOf = (context: ChangeContext, state: typeof DraftStateSchema.Type) => {
            const { tap, inputs } = context;
            const players = playersOf(state);
            const at = (position: number) => players[Number(tap.args[position])];
            const first = at(0);
            const second = at(1);
            const number = (position: number) => Number(tap.args[position]);
            const roster = inputs.members.map(member => member.personId);

            switch (tap.op) {
                case 'w': {
                    return Effect.succeed(isDefined(first) && isDefined(second) ? swapOrPlace(state, first, second) : state);
                }
                case 'm': {
                    if (!isDefined(first)) {
                        return Effect.succeed(state);
                    }
                    const guests = tap.args[2] === '1' ? hostGuestsInTeam(state, inputs, first) : [];

                    return Effect.succeed(movePlayers(state, [first, ...guests], number(1)));
                }
                case 'l': {
                    return Effect.succeed(isDefined(first) ? toggleLock(state, first) : state);
                }
                case 'k': {
                    return Effect.succeed(isDefined(first) ? toggleKeeper(state, first) : state);
                }
                case 'u': {
                    return Effect.succeed(syncByAdmin(undo(state), roster));
                }
                case 'h': {
                    return Effect.succeed(shuffled(inputs, state));
                }
                case 'V': {
                    const next = syncByAdmin(nextVariant(inputs, state), roster);

                    return Effect.succeed(isNotEmptyArray(next.pending) ? rebalanced(inputs, next) : next);
                }
                case 'b':
                case 'A': {
                    return Effect.succeed(rebalanced(inputs, state));
                }
                case 'f': {
                    return Effect.succeed(freshState(inputs, state.teams.length, state));
                }
                case 'n': {
                    return Effect.succeed(freshState(inputs, Math.max(2, Math.min(6, number(0))), state));
                }
                case 'C': {
                    const badge = badges[number(1)];

                    return Effect.succeed(isDefined(badge) ? setColour(state, number(0), badge.colour) : state);
                }
                default: {
                    return rosterTransform(context, state);
                }
            }
        };

        const applyChange = Effect.fn('TeamRosterService.applyChange')(function* (context: ChangeContext) {
            return yield* teamDraftService.change(
                {
                    sessionId: context.tap.sessionId,
                    version: context.tap.version,
                    key: `${context.user.tgUserId}:${context.tap.op}:${context.tap.args.join(':')}`,
                    actorPersonId: context.actorPersonId
                },
                state => transformOf(context, state)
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
