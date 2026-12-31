import { AssignedByEnum } from '../enum/assigned-by.enum.ts';

import { play } from './play.constant.ts';

export const assignedByEnum = play.enum('assigned_by', AssignedByEnum);
