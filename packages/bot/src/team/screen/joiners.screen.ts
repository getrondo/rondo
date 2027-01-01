import { isNotEmptyArray } from '@rnw-community/shared';

import { teamsCallback } from '../../@generic/util/teams-callback.util.ts';
import { toShortId } from '../../@generic/util/to-short-id.util.ts';
import { baseOf } from '../util/base-of.util.ts';
import { editorBackRow } from '../util/editor-back-row.util.ts';
import { teamHeader } from '../util/team-header.util.ts';
import { teamsText } from '../util/teams-text.util.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { EditorViewInterface } from '../interface/editor-view.interface.ts';
import type { PersonIdType } from '@rondo/contracts';

export const joinersScreen = (
    user: MenuUserInterface,
    view: EditorViewInterface,
    candidates: readonly { readonly personId: PersonIdType; readonly displayName: string }[]
): ScreenInterface => ({
    text: [teamHeader(user, view), teamsText(user.locale, isNotEmptyArray(candidates) ? 'joinTitle' : 'noJoiners')].join('\n'),
    keyboard: [
        ...candidates.map(candidate => [
            { text: candidate.displayName, callback_data: teamsCallback.build(baseOf(view), 'J', [toShortId(candidate.personId)]) }
        ]),
        [{ text: teamsText(user.locale, 'writeName'), callback_data: teamsCallback.build(baseOf(view), 'g') }],
        editorBackRow(user, view)
    ]
});
