import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { type SessionIdType, type CommunityIdType, type PersonIdType, DraftStateSchema } from '@rondo/contracts';
import { DbService, team, teamColor, teamDraft } from '@rondo/db';
import { and, eq } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { ActionFailedError } from '../../@generic/error/action-failed.error.ts';
import { paddedColours } from '../../@generic/util/padded-colours.util.ts';
import { SquadService } from '../../lineup/service/squad.service.ts';
import { freshState } from '../util/fresh-state.util.ts';
import { markRosterChanged as markChanged } from '../util/mark-roster-changed.util.ts';
import { seededState } from '../util/seeded-state.util.ts';
import { syncDraft } from '../util/sync-draft.util.ts';
import { syncRoster } from '../util/sync-roster.util.ts';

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
                return yield* ActionFailedError.make({ failure: { code: 'draft_unreadable', sessionId, version: row.version } });
            }

            const state = decoded.value;
            return Option.some<DraftRowInterface>({
                ...row,
                state: { ...state, colours: paddedColours(state.colours, state.teams.length) }
            });
        });

        const readable = Effect.fn('TeamDraftService.readable')(function* (sessionId: SessionIdType) {
            return yield* load(sessionId).pipe(
                Effect.catchTag('ActionFailedError', () => Effect.succeed(Option.none<DraftRowInterface>()))
            );
        });

        const requireDraft = Effect.fn('TeamDraftService.requireDraft')(function* (sessionId: SessionIdType) {
            const row = yield* load(sessionId);
            return Option.isSome(row) ? row.value : yield* ActionFailedError.make({ failure: { code: 'no_teams' } });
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

        const create = Effect.fn('TeamDraftService.create')(function* (
            inputs: TeamInputsInterface,
            actorPersonId: PersonIdType | null,
            rebuildVersion?: number
        ) {
            const stored = yield* storedSquad(inputs.game.id);
            const seeded = seededState(inputs, stored);
            const state = seeded ?? freshState(inputs);

            const encoded = yield* encodeState(state).pipe(Effect.orDie);
            const { id: sessionId, communityId } = inputs.game;
            if (!isDefined(rebuildVersion)) {
                const row = { sessionId, communityId, state: encoded, proposedAt: null, updatedBy: actorPersonId };
                const [inserted] = yield* db.insert(teamDraft).values(row).onConflictDoNothing().returning();
                return isDefined(inserted) ? { ...inserted, state } : yield* requireDraft(sessionId);
            }

            // A stale or forged rebuild button cannot replace a readable draft or another version
            const current = and(eq(teamDraft.sessionId, sessionId), eq(teamDraft.version, rebuildVersion));
            const [existing] = yield* db.select().from(teamDraft).where(current);
            if (isDefined(existing) && Option.isNone(decodeState(existing.state))) {
                yield* db
                    .update(teamDraft)
                    .set({ state: encoded, version: rebuildVersion + 1, updatedBy: actorPersonId })
                    .where(current);
            }

            return yield* requireDraft(sessionId);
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
            const synced = syncDraft(inputs, row, 'open');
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
            const next = syncDraft(inputs, row, 'proposal');
            if (next === row.state) {
                return row;
            }

            const saved = yield* saveState(row, next, null);

            return Option.getOrElse(saved, () => row);
        });

        // A squad posted by hand replaces the draft: the bot's proposal and its notes are over, old screens go stale
        const reseed = Effect.fn('TeamDraftService.reseed')(function* (communityId: CommunityIdType, sessionId: SessionIdType) {
            const version = yield* lockedVersion(sessionId);
            if (!isDefined(version)) {
                return;
            }
            const draft = yield* readable(sessionId);
            if (Option.isNone(draft)) {
                return;
            }

            const inputs = yield* teamInputService.load(communityId, sessionId);
            const stored = yield* storedSquad(sessionId);
            const seeded = seededState(inputs, stored);

            if (!isDefined(seeded)) {
                return;
            }

            yield* db
                .update(teamDraft)
                .set({
                    state: yield* encodeState(seeded).pipe(Effect.orDie),
                    version: version + 1,
                    proposedAt: null,
                    publishedAt: null
                })
                .where(eq(teamDraft.sessionId, sessionId));
        });

        const protectRoster = Effect.fn('TeamDraftService.protectRoster')(function* (sessionId: SessionIdType, publishedAt?: Date) {
            yield* lockedVersion(sessionId);
            const { state, version } = yield* requireDraft(sessionId);
            // Keep later edits, but never let Undo withdraw a player after the group has seen the lineup
            const boundary = state.history.findIndex(entry => isDefined(entry.roster));
            if (boundary === -1 && !isDefined(publishedAt)) {
                return;
            }
            const next = { ...state, history: state.history.slice(0, boundary) };
            const patch = boundary === -1 ? {} : { state: yield* encodeState(next).pipe(Effect.orDie), version: version + 1 };
            yield* db
                .update(teamDraft)
                .set({ ...patch, publishedAt })
                .where(eq(teamDraft.sessionId, sessionId));
        });

        const markRosterChanged = Effect.fn('TeamDraftService.markRosterChanged')(function* (sessionId: SessionIdType, now: Date) {
            yield* markChanged(db, sessionId, now);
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

        return {
            isRosterMoved,
            load,
            readable,
            requireDraft,
            create,
            open,
            lockedVersion,
            change,
            prepareProposal,
            reseed,
            protectRoster,
            markRosterChanged
        };
    })
}) {
    static readonly layer = Layer.effect(TeamDraftService, TeamDraftService.make);
}
