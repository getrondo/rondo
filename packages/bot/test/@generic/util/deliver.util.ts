import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { handleUpdate } from '../../../src/update/handler/handle-update.handler.ts';
import { updates } from '../constant/updates.constant.ts';

import type { Update } from 'grammy/types';

export const deliver = (body: Omit<Update, 'update_id'> & { readonly update_id?: number }) => {
    updates.current += 1;

    return handleUpdate({ update_id: updates.current, ...body }).pipe(Effect.flatMap(Option.getOrElse(() => Effect.void)));
};
