import type { VoteMatchInterface } from '../interface/vote-match.interface.ts';
import type { AliasIdType, PersonIdType } from '@rondo/contracts';

export const firstAliasPerPerson = (matches: readonly VoteMatchInterface[]): VoteMatchInterface[] => {
    const sharedByName = new Map<string, number>();

    for (const { personId, aliasId, shared } of matches) {
        sharedByName.set(`${personId}|${aliasId}`, (sharedByName.get(`${personId}|${aliasId}`) ?? 0) + shared);
    }

    const aliasByPerson = new Map<PersonIdType, AliasIdType>();
    const sharedOf = ({ personId, aliasId }: VoteMatchInterface): number => sharedByName.get(`${personId}|${aliasId}`) ?? 0;

    for (const match of matches.toSorted((left, right) => sharedOf(right) - sharedOf(left))) {
        aliasByPerson.set(match.personId, aliasByPerson.get(match.personId) ?? match.aliasId);
    }

    return matches.filter(({ personId, aliasId }) => aliasByPerson.get(personId) === aliasId);
};
