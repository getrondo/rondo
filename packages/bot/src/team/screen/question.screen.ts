import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { openQuestion } from '@rondo/core';
import { escapeHtml } from '@rondo/telegram';

import { teamsCallback } from '../../@generic/util/teams-callback.util.ts';
import { teamsText } from '../util/teams-text.util.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { TeamsBaseInterface } from '../../@generic/interface/teams-base.interface.ts';
import type { PasteSchema } from '@rondo/contracts';

export const questionScreen = (
    user: MenuUserInterface,
    paste: typeof PasteSchema.Type,
    base: TeamsBaseInterface
): ScreenInterface | null => {
    const { ambiguous, unknown } = openQuestion(paste);
    const member = paste.teams.flatMap(team => team.members)[ambiguous];

    if (isDefined(member)) {
        return {
            text: teamsText(user.locale, 'whoIs', { name: escapeHtml(member.name) }),
            keyboard: [
                ...member.candidates.map((candidate, index) => [
                    { text: candidate.label, callback_data: teamsCallback.build(base, 'Q', [paste.revision, ambiguous, index]) }
                ]),
                [{ text: teamsText(user.locale, 'skip'), callback_data: teamsCallback.build(base, 'Q', [paste.revision, ambiguous, 'n']) }]
            ]
        };
    }

    return isNotEmptyArray(unknown)
        ? {
              text: teamsText(user.locale, 'unknownNames', { names: escapeHtml(unknown.join(', ')) }),
              keyboard: [
                  [
                      { text: teamsText(user.locale, 'addAsGuests'), callback_data: teamsCallback.build(base, 'U', [paste.revision, 1]) },
                      { text: teamsText(user.locale, 'skip'), callback_data: teamsCallback.build(base, 'U', [paste.revision, 0]) }
                  ]
              ]
          }
        : null;
};
