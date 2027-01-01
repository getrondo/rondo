import { isDefined } from '@rnw-community/shared';

import type { RecordedMatchInterface } from '../interface/recorded-match.interface.ts';
import type { EntryType } from '../type/entry.type.ts';
import type { FieldType } from '../type/field.type.ts';
import type { RecordedMatchType } from '../type/recorded-match.type.ts';
import type { MatchIdType } from '@rondo/contracts';

// Only starts still in the record supersede earlier unfinished matches on the same field or sharing a team
// Finishing a match changes rotation order, never its original start
export const activeMatches = (entries: readonly EntryType[], byId: ReadonlyMap<MatchIdType, RecordedMatchType>, fieldCount: number) => {
    const seen = new Set<MatchIdType>();
    const ended = new Set<MatchIdType>();
    const active = new Map<FieldType, RecordedMatchInterface>();
    for (const { body } of entries) {
        if (body.kind === 'reopen') {
            ended.delete(body.matchId);
        }
        if (body.kind === 'score' || body.kind === 'outcome') {
            ended.add(body.matchId);
        }
        const match = 'teams' in body ? byId.get(body.matchId) : null;
        if (!isDefined(match) || seen.has(match.id)) {
            continue;
        }
        seen.add(match.id);
        const { field, teams } = match;
        for (const [pitch, prior] of active) {
            // A disabled field cannot block undo of a match that had already ended when that field started
            if (field > fieldCount && ended.has(prior.id)) {
                continue;
            }
            if (pitch === field || teams.some(team => prior.teams.includes(team))) {
                active.delete(pitch);
            }
        }
        if (field <= fieldCount && !match.isFinal) {
            active.set(field, match);
        }
    }
    return active;
};
