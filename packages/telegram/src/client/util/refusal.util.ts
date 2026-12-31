import { GrammyError } from 'grammy';

import type { ApiError } from 'grammy/types';

export const refusal = (method: string, description: string, failure?: Pick<ApiError, 'error_code' | 'parameters'>): GrammyError =>
    new GrammyError(`Call to '${method}' failed!`, { ok: false, description, ...(failure ?? { error_code: 400 }) }, method, {});
