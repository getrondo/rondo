import { teamName } from '@rondo/core';

import { badgeAt } from './badge-at.util.ts';

import type { EditorViewInterface } from '../interface/editor-view.interface.ts';
import type { LocaleEnum } from '@rondo/contracts';

export const teamAt = (locale: `${LocaleEnum}`, view: Pick<EditorViewInterface, 'row'>, team: number): string =>
    teamName(locale, badgeAt(view, team), team);
