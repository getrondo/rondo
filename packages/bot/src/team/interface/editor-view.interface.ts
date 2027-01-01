import type { PersonIdType, SignupStatusEnum } from '@rondo/contracts';
import type { DraftRowInterface, TeamInputsInterface, LineupPlanInterface } from '@rondo/core';

export interface EditorViewInterface {
    readonly row: DraftRowInterface;
    readonly inputs: TeamInputsInterface;
    readonly plan: LineupPlanInterface;
    readonly roster: readonly {
        readonly personId: PersonIdType;
        readonly version: string;
        readonly hostId: PersonIdType | null;
        readonly status: SignupStatusEnum;
        readonly displayName: string;
    }[];
    readonly waiting: readonly string[];
    readonly joinedNames: readonly string[];
    readonly leftNames: readonly string[];
    readonly noShows: ReadonlySet<PersonIdType> | null;
    readonly selected: PersonIdType | null;
    readonly page: number;
    readonly notes: readonly string[];
    // What the last send left: receipts shown, edits refused, or a refresh instead of a send
    readonly after: { readonly receipts: readonly bigint[]; readonly refused: readonly bigint[]; readonly isRefresh: boolean } | null;
    readonly offerLevels: boolean;
}
