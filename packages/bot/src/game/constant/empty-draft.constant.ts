import type { DraftSchema } from '@rondo/contracts';

export const emptyDraft: typeof DraftSchema.cases.new.Type = {
    flow: 'new',
    view: 'main',
    manual: false,
    page: 0,
    localDate: null,
    localTime: null,
    venueId: null,
    fields: null,
    places: null,
    sized: false,
    note: null,
    sessionId: null,
    summary: null,
    notice: null,
    audience: [],
    custom: false,
    uncertain: false,
    warning: null,
    targets: [],
    restore: null
};
