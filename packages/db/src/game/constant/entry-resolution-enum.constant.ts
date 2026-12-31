import { EntryResolutionEnum } from '../enum/entry-resolution.enum.ts';

import { play } from './play.constant.ts';

export const entryResolutionEnum = play.enum('entry_resolution', EntryResolutionEnum);
