import * as Arr from 'effect/Array';
import * as Option from 'effect/Option';

import { isCertainSet } from './is-certain-set.util.ts';
import { isOpen } from './is-open.util.ts';
import { matchSet } from './match-set.util.ts';
import { splitByGaps } from './split-by-gaps.util.ts';

import type { AliasGameInterface } from '../interface/alias-game.interface.ts';
import type { LinkDecisionsInterface } from '../interface/link-decisions.interface.ts';
import type { LinkEvidenceInterface } from '../interface/link-evidence.interface.ts';
import type { AliasIdType, PersonIdType } from '@rondo/contracts';

interface AssignmentInput {
    readonly evidence: LinkEvidenceInterface;
    readonly aliasId: AliasIdType;
    readonly personIds: readonly PersonIdType[];
    readonly segment: readonly AliasGameInterface[];
}

const gameAssignments = ({ evidence, aliasId, personIds, segment }: AssignmentInput) =>
    segment.flatMap(({ sessionId }) => {
        const yes = evidence.squads.find(squad => squad.sessionId === sessionId)?.yes;
        const playing = personIds.filter(personId => yes?.has(personId) === true);
        const entries = evidence.entries.filter(entry => entry.aliasId === aliasId && entry.sessionId === sessionId);
        return entries.every(entry => isOpen(entry)) && playing.length === entries.length
            ? Arr.zipWith(entries, playing, (entry, personId) => ({ entry, personId }))
            : [];
    });

export const sharedAssignments = (evidence: LinkEvidenceInterface, decisions: LinkDecisionsInterface, aliasId: AliasIdType) =>
    splitByGaps(evidence.sharedTimelines.get(aliasId) ?? []).flatMap(segment => {
        const isPossible = (personId: PersonIdType): boolean => {
            const otherGames = evidence.gamesUnderOtherName(personId, aliasId);

            return (
                segment.every(({ sessionId }) => !otherGames.has(sessionId)) &&
                !decisions.isRejected(
                    aliasId,
                    personId,
                    segment.map(({ sessionId }) => sessionId)
                )
            );
        };

        return matchSet(evidence.squads, segment, isPossible).pipe(
            Option.filter(found => isCertainSet(found)),
            Option.match({
                onNone: () => [],
                onSome: ({ personIds }) => gameAssignments({ evidence, aliasId, personIds, segment })
            })
        );
    });
