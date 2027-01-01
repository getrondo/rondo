import { nameOf } from './name-of.util.ts';
import { whatChanges } from './what-changes.util.ts';

import type { WaitingInterface } from '@rondo/board';
import type { LocaleEnum } from '@rondo/contracts';
import type { GameViewInterface } from '@rondo/core';

export const changeText = (locale: `${LocaleEnum}`, view: GameViewInterface, { by, body }: WaitingInterface): string =>
    `${nameOf(view, by)}: ${whatChanges(locale, view, body)}`;
