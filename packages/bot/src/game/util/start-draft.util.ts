import { isDefined } from '@rnw-community/shared';

import { emptyDraft } from '../constant/empty-draft.constant.ts';

import { candidatesOf } from './candidates-of.util.ts';
import { fromCandidate } from './from-candidate.util.ts';

import type { NewGameDataInterface } from '../interface/new-game-data.interface.ts';
import type { DraftSchema } from '@rondo/contracts';

export const startDraft = (data: NewGameDataInterface): typeof DraftSchema.cases.new.Type => {
    const [first] = candidatesOf(data);

    return isDefined(first) ? fromCandidate(first, data, null) : { ...emptyDraft, manual: true, view: 'day', notice: 'tooLittle' };
};
