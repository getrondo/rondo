import { isNotEmptyString } from '@rnw-community/shared';

import type { ActionSchema } from '@rondo/contracts';

export const sessionOf = (action: typeof ActionSchema.Type): string =>
    'sessionId' in action && isNotEmptyString(action.sessionId) ? action.sessionId : '';
