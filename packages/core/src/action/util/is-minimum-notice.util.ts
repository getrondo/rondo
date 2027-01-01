import type { ActionSchema } from '@rondo/contracts';

export const isMinimumNotice = (action: typeof ActionSchema.Type): boolean => action._tag === 'update_session' && action.reminder === true;
