import { isDefined } from '@rnw-community/shared';
import { VenueIdSchema, type DraftSchema } from '@rondo/contracts';
import { sizeAt } from '@rondo/core';

import { fromShortId } from '../../@generic/util/from-short-id.util.ts';
import { emptyDraft } from '../constant/empty-draft.constant.ts';

import { advance } from './advance.util.ts';
import { candidatesOf } from './candidates-of.util.ts';
import { destinationChoices } from './destination-choices.util.ts';
import { draftMinimum } from './draft-minimum.util.ts';
import { fromCandidate } from './from-candidate.util.ts';
import { isPastToday } from './is-past-today.util.ts';
import { placesOf } from './places-of.util.ts';
import { withPlaces } from './with-places.util.ts';
import { withVenue } from './with-venue.util.ts';

import type { NewGameDataInterface } from '../interface/new-game-data.interface.ts';
import type { DraftViewType } from '../type/draft-view.type.ts';

const isComplete = (draft: typeof DraftSchema.cases.new.Type): boolean =>
    isDefined(draft.localDate) && isDefined(draft.venueId) && isDefined(draft.localTime) && draft.sized;

const previousView = (draft: typeof DraftSchema.cases.new.Type): DraftViewType => {
    if (draft.view === 'venues' || draft.view === 'venue_name') {
        return 'place';
    }

    if (!draft.manual || isComplete(draft)) {
        return 'main';
    }

    const order: DraftViewType[] = ['day', 'place', 'time', 'size', 'main'];
    const position = order.indexOf(draft.view);

    return position > 0 ? (order[position - 1] ?? 'day') : 'day';
};

const back = (draft: typeof DraftSchema.cases.new.Type): typeof DraftSchema.cases.new.Type => {
    if (draft.view === 'map' || draft.view === 'address') {
        return advance(draft);
    }

    if (draft.manual && draft.view === 'day' && isDefined(draft.restore)) {
        return { ...draft, ...draft.restore, manual: false, restore: null, view: 'main', notice: null, summary: null };
    }

    return { ...draft, view: previousView(draft), notice: null };
};

const stepMinimum = (
    draft: typeof DraftSchema.cases.new.Type,
    data: NewGameDataInterface,
    step: number
): typeof DraftSchema.cases.new.Type => {
    const minimum = Math.min(99, Math.max(1, draftMinimum(draft, data) + step));
    const places = isDefined(draft.places) ? Math.max(draft.places, minimum) : null;

    return { ...draft, minimum, places, custom: true, notice: null, summary: null };
};

const stepPlaces = (
    draft: typeof DraftSchema.cases.new.Type,
    data: NewGameDataInterface,
    step: number
): typeof DraftSchema.cases.new.Type => {
    const places = Math.min(99, Math.max(1, placesOf(draft, data) + step));

    return { ...draft, places, sized: true, custom: true, summary: null, notice: null };
};

const compact = (value: string): string => `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`;

const restoreOf = (draft: typeof DraftSchema.cases.new.Type): (typeof DraftSchema.cases.new.Type)['restore'] => ({
    localDate: draft.localDate,
    localTime: draft.localTime,
    venueId: draft.venueId,
    fields: draft.fields,
    minimum: draft.minimum,
    places: draft.places,
    sized: draft.sized,
    custom: draft.custom,
    note: draft.note,
    sessionId: draft.sessionId
});

const ops: Readonly<
    Record<string, (draft: typeof DraftSchema.cases.new.Type, arg: string, data: NewGameDataInterface) => typeof DraftSchema.cases.new.Type>
> = {
    a: (draft, arg, data) => {
        const picked = candidatesOf(data).find(candidate => candidate.localDate === compact(arg));

        return isDefined(picked) ? fromCandidate(picked, data, draft) : draft;
    },
    i: draft => ({ ...draft, notice: 'minimumHint' }),
    'i-': (draft, _arg, data) => stepMinimum(draft, data, -1),
    'i+': (draft, _arg, data) => stepMinimum(draft, data, 1),
    'p-': (draft, _arg, data) => stepPlaces(draft, data, -1),
    'p+': (draft, _arg, data) => stepPlaces(draft, data, 1),
    pz: draft => ({ ...draft, view: 'size', notice: null }),
    ps: (draft, arg) => withPlaces(draft, arg === '0' ? null : Number(arg)),
    pf: (draft, arg, data) => {
        const fields = Number(arg);
        const suggested = sizeAt(data.history, draft.venueId, draft.localDate ?? data.today).places;
        const places = !draft.custom && !isDefined(suggested) && isDefined(draft.places) ? fields * 15 : draft.places;
        return { ...draft, fields, places, minimum: draft.custom ? draft.minimum : null, summary: null };
    },
    t: draft => ({ ...draft, view: 'time', notice: null }),
    ts: (draft, arg, data) => {
        const localTime = `${arg.slice(0, 2)}:${arg.slice(2, 4)}`;

        return isPastToday(data, draft.localDate, localTime) ? { ...draft, notice: 'pastTime' } : advance({ ...draft, localTime });
    },
    v: draft => ({ ...draft, view: 'place', page: 0, notice: null }),
    vl: (draft, arg) => ({ ...draft, view: 'venues', page: Number(arg), notice: null }),
    vs: (draft, arg, data) => {
        const venueId = fromShortId(arg, VenueIdSchema);

        return isDefined(venueId) ? withVenue({ draft, venueId, data, view: null }) : draft;
    },
    vn: draft => ({ ...draft, view: 'venue_name', notice: null }),
    ms: draft => advance(draft),
    d: draft => ({ ...draft, view: 'day', notice: null }),
    ds: (draft, arg, data) =>
        isPastToday(data, compact(arg), draft.localTime)
            ? { ...draft, notice: 'pastTime' }
            : advance({ ...draft, localDate: compact(arg) }),
    m: draft => ({ ...emptyDraft, manual: true, view: 'day', audience: draft.audience, restore: restoreOf(draft) }),
    au: draft => ({ ...draft, view: 'dest', notice: null }),
    to: (draft, arg, data) => {
        const choice = destinationChoices(data).find(entry => entry.key === arg);

        return isDefined(choice) ? { ...draft, audience: choice.audience, view: 'main', notice: null, summary: null } : draft;
    },
    ad: draft => ({ ...draft, view: 'address', notice: null }),
    nt: draft => ({ ...draft, view: 'note', notice: null }),
    nn: draft => advance({ ...draft, note: null }),
    b: draft => back(draft)
};

export const applyOp = (
    draft: typeof DraftSchema.cases.new.Type,
    { op, arg }: { readonly op: string; readonly arg: string },
    data: NewGameDataInterface
): typeof DraftSchema.cases.new.Type => {
    const apply = ops[op];

    return isDefined(apply) ? apply(draft, arg, data) : draft;
};
