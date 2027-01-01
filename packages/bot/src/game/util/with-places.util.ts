import { advance } from './advance.util.ts';

import type { DraftSchema } from '@rondo/contracts';

export const withPlaces = (draft: typeof DraftSchema.cases.new.Type, places: number | null): typeof DraftSchema.cases.new.Type =>
    advance({ ...draft, places, sized: true, custom: true });
