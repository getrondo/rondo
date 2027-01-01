import { teamsCallback } from '../../@generic/util/teams-callback.util.ts';

import { baseOf } from './base-of.util.ts';
import { teamsText } from './teams-text.util.ts';

import type { MenuButtonInterface } from '../../@generic/interface/menu-button.interface.ts';
import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { EditorViewInterface } from '../interface/editor-view.interface.ts';

export const editorBackRow = (user: MenuUserInterface, view: EditorViewInterface): MenuButtonInterface[] => [
    { text: teamsText(user.locale, 'toEditor'), callback_data: teamsCallback.build(baseOf(view), 'e') }
];
