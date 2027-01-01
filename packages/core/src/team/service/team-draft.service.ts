import { isDefined, isEmptyArray, isNotEmptyArray } from '@rnw-community/shared';
import { type SessionIdType, type CommunityIdType, type PersonIdType, DraftStateSchema } from '@rondo/contracts';
import { DbService, team, teamColor, teamDraft } from '@rondo/db';
import { and, eq } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { paddedColours } from '../../@generic/util/padded-colours.util.ts';
import { SquadService } from '../../lineup/service/squad.service.ts';
import { freshState } from '../util/fresh-state.util.ts';
import { goalkeepersOf } from '../util/goalkeepers-of.util.ts';
import { rebalanced } from '../util/rebalanced.util.ts';
import { seededState } from '../util/seeded-state.util.ts';
import { syncRoster } from '../util/sync-roster.util.ts';
import { usualTeamCount } from '../util/usual-team-count.util.ts';

import { TeamInputService } from './team-input.service.ts';

import type { DraftRowInterface } from '../interface/draft-row.interface.ts';
import type { TeamInputsInterface } from '../interface/team-inputs.interface.ts';

const encodeState = Schema.encodeEffect(DraftStateSchema, { onExcessProperty: 'error' });

const decodeState = Schema.decodeUnknownOption(DraftStateSchema);

interface DraftChange {
    readonly _tag: 'changed' | 'repeat' | 'stale';
    readonly row: DraftRowInterface;
}

export class TeamDraftService extends Context.Service<TeamDraftService>()('@rondo/core/TeamDraftService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;
        const squadService = yield* SquadService;
        const teamInputService = yield* TeamInputService;

        const load = Effect.fn('TeamDraftService.load')(function* (sessionId: SessionIdType) {
            const [row] = yield* db.select().from(teamDraft).where(eq(teamDraft.sessionId, sessionId));

            if (!isDefined(row)) {
                return Option.none<DraftRowInterface>();
            }
            const decoded = decodeState(row.state);
            if (Option.isNone(decoded)) {
                yield* Effect.logWarning('team_draft_invalid', { sessionId });
            }

            return decoded.pipe(
                Option.map((state): DraftRowInterface => ({
                    ...row,
                    state: { ...state, colours: paddedColours(state.colours, state.teams.length) }
                }))
            );
        });

        const requireDraft = Effect.fn('TeamDraftService.requireDraft')(function* (sessionId: SessionIdType) {
            const row = yield* load(sessionId);
            return yield* Effect.fromOption(row).pipe(Effect.orDie);
        });

        const storedSquad = Effect.fn('TeamDraftService.storedSquad')(function* (sessionId: SessionIdType) {
            const teams = yield* db
                .select({ ordinal: team.ordinal, emoji: teamColor.emoji, name: teamColor.name })
                .from(team)
                .leftJoin(teamColor, eq(teamColor.id, team.colorId))
                .where(eq(team.sessionId, sessionId));
            const members = yield* squadService.forSession(sessionId);

            return [
                ...teams.map(row => ({ ...row, personId: null, isGk: null })),
                ...members.map(member => {
                    const colour = teams.find(row => row.ordinal === member.ordinal);

                    return {
                        ordinal: member.ordinal,
                        personId: member.personId,
                        isGk: member.isGk,
                        emoji: colour?.emoji ?? null,
                        name: colour?.name ?? null
                    };
                })
            ];
        });

        const create = Effect.fn('TeamDraftService.create')(function* (inputs: TeamInputsInterface, actorPersonId: PersonIdType | null) {
            const stored = yield* storedSquad(inputs.game.id);
            const seeded = seededState(inputs, stored);
            const state = seeded ?? freshState(inputs, usualTeamCount(inputs.players.length));

            const encoded = yield* encodeState(state).pipe(Effect.orDie);
            const { id: sessionId, communityId } = inputs.game;
            const row = { sessionId, communityId, state: encoded, proposedAt: null, updatedBy: actorPersonId };
            const [inserted] = yield* db.insert(teamDraft).values(row).onConflictDoNothing().returning();
            if (isDefined(inserted)) {
                return { ...inserted, state };
            }

            const [existing] = yield* db.select().from(teamDraft).where(eq(teamDraft.sessionId, sessionId));
            if (isDefined(existing) && Option.isNone(decodeState(existing.state))) {
                // Both the editor and the scheduled proposal have already read and reported the unreadable draft
                yield* db
                    .update(teamDraft)
                    .set({ state: encoded, version: existing.version + 1, updatedBy: actorPersonId })
                    .where(and(eq(teamDraft.sessionId, sessionId), eq(teamDraft.version, existing.version)));
            }

            return yield* requireDraft(inputs.game.id);
        });

        const saveState = Effect.fn('TeamDraftService.saveState')(function* (
            row: DraftRowInterface,
            state: typeof DraftStateSchema.Type,
            actorPersonId: PersonIdType | null
        ) {
            const [saved] = yield* db
                .update(teamDraft)
                .set({
                    state: yield* encodeState(state).pipe(Effect.orDie),
                    version: row.version + 1,
                    updatedBy: actorPersonId
                })
                .where(and(eq(teamDraft.sessionId, row.sessionId), eq(teamDraft.version, row.version)))
                .returning({ version: teamDraft.version });

            return isDefined(saved)
                ? Option.some<DraftRowInterface>({ ...row, state, version: saved.version })
                : Option.none<DraftRowInterface>();
        });

        const open = Effect.fn('TeamDraftService.open')(function* (
            communityId: CommunityIdType,
            sessionId: SessionIdType,
            actorPersonId: PersonIdType | null
        ) {
            const inputs = yield* teamInputService.load(communityId, sessionId);
            const found = yield* load(sessionId);
            const row = Option.isSome(found) ? found.value : yield* create(inputs, actorPersonId);
            const synced = syncRoster(
                row.state,
                inputs.members.map(member => member.personId),
                goalkeepersOf(inputs)
            );
            const saved = synced === row.state ? Option.fromNullishOr(row) : yield* saveState(row, synced, actorPersonId);
            const current = Option.isSome(saved) ? saved.value : yield* requireDraft(sessionId);

            return { row: current, inputs };
        });

        // The draft row is held until the transaction ends: its version cannot move under the caller
        const lockedVersion = Effect.fn('TeamDraftService.lockedVersion')(function* (sessionId: SessionIdType) {
            const [row] = yield* db
                .select({ version: teamDraft.version })
                .from(teamDraft)
                .where(eq(teamDraft.sessionId, sessionId))
                .for('update');

            return row?.version ?? null;
        });

        const change = Effect.fn('TeamDraftService.change')(function* <Failure, Requirements>(
            tap: {
                readonly sessionId: SessionIdType;
                readonly version: number;
                readonly key: string;
                readonly actorPersonId: PersonIdType | null;
            },
            transform: (state: typeof DraftStateSchema.Type) => Effect.Effect<typeof DraftStateSchema.Type, Failure, Requirements>
        ) {
            return yield* db.transaction(() =>
                Effect.gen(function* () {
                    yield* lockedVersion(tap.sessionId);
                    const row = yield* requireDraft(tap.sessionId);

                    if (row.version !== tap.version) {
                        const isRepeat = row.version === tap.version + 1 && row.state.lastTap === tap.key;

                        return { _tag: isRepeat ? 'repeat' : 'stale', row } satisfies DraftChange;
                    }

                    const next = yield* transform(row.state);

                    if (next === row.state) {
                        return { _tag: 'changed', row } satisfies DraftChange;
                    }

                    const saved = yield* saveState(row, { ...next, lastTap: tap.key }, tap.actorPersonId);

                    return Option.isSome(saved)
                        ? ({ _tag: 'changed', row: saved.value } satisfies DraftChange)
                        : ({
                              _tag: 'stale',
                              row: yield* requireDraft(tap.sessionId)
                          } satisfies DraftChange);
                })
            );
        });

        const prepareProposal = Effect.fn('TeamDraftService.prepareProposal')(function* (
            inputs: TeamInputsInterface,
            row: DraftRowInterface
        ) {
            const synced = syncRoster(
                row.state,
                inputs.members.map(member => member.personId),
                goalkeepersOf(inputs)
            );
            const placed = isEmptyArray(row.state.history)
                ? freshState(inputs, usualTeamCount(inputs.players.length))
                : rebalanced(inputs, synced);
            const next = isNotEmptyArray(synced.pending) || isEmptyArray(row.state.history) ? { ...placed, joined: [], left: [] } : synced;

            if (next === row.state) {
                return row;
            }

            const saved = yield* saveState(row, next, null);

            return Option.getOrElse(saved, () => row);
        });

        // A squad posted by hand replaces the draft: the bot's proposal and its notes are over, old screens go stale
        const reseed = Effect.fn('TeamDraftService.reseed')(function* (communityId: CommunityIdType, sessionId: SessionIdType) {
            const found = yield* load(sessionId);
            const inputs = yield* teamInputService.load(communityId, sessionId);
            const stored = yield* storedSquad(sessionId);
            const seeded = seededState(inputs, stored);

            if (Option.isNone(found) || !isDefined(seeded)) {
                return;
            }

            yield* db
                .update(teamDraft)
                .set({
                    state: yield* encodeState(seeded).pipe(Effect.orDie),
                    version: found.value.version + 1,
                    proposedAt: null,
                    publishedAt: null
                })
                .where(eq(teamDraft.sessionId, sessionId));
        });

        const markRosterChanged = Effect.fn('TeamDraftService.markRosterChanged')(function* (sessionId: SessionIdType, now: Date) {
            yield* db.update(teamDraft).set({ changedAt: now }).where(eq(teamDraft.sessionId, sessionId));
        });

        // Someone joined or left since the screen was drawn, or a newcomer is not placed yet: the admin sees the change first
        const isRosterMoved = Effect.fn('TeamDraftService.isRosterMoved')(function* (
            communityId: CommunityIdType,
            sessionId: SessionIdType
        ) {
            const row = yield* load(sessionId);

            if (Option.isNone(row)) {
                return false;
            }

            const { state } = row.value;
            const inputs = yield* teamInputService.load(communityId, sessionId);

            return (
                isNotEmptyArray(state.pending) ||
                syncRoster(
                    state,
                    inputs.members.map(member => member.personId)
                ) !== state
            );
        });

        return { isRosterMoved, load, create, open, lockedVersion, change, prepareProposal, reseed, markRosterChanged };
    })
}) {
    static readonly layer = Layer.effect(TeamDraftService, TeamDraftService.make);
}
