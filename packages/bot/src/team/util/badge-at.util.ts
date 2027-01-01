import { badgeOfColour } from '@rondo/core';

import type { EditorViewInterface } from '../interface/editor-view.interface.ts';

export const badgeAt = (view: Pick<EditorViewInterface, 'row'>, team: number): string =>
    badgeOfColour(view.row.state.colours[team])?.badge ?? `${team + 1}.`;
