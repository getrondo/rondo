import { AssistantRoleEnum } from '../enum/assistant-role.enum.ts';

import { comms } from './comms.constant.ts';

export const assistantRoleEnum = comms.enum('assistant_role', AssistantRoleEnum);
