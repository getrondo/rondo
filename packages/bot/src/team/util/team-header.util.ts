import { formatSessionLabel } from '@rondo/core';
import { escapeHtml } from '@rondo/telegram';

import { teamsText } from './teams-text.util.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { EditorViewInterface } from '../interface/editor-view.interface.ts';

export const teamHeader = (user: MenuUserInterface, view: EditorViewInterface): string =>
    teamsText(user.locale, 'editorTitle', { label: escapeHtml(formatSessionLabel(user.locale, view.inputs.game)) });
