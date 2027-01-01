import { playersOf } from '@rondo/core';
import { escapeHtml } from '@rondo/telegram';

import { baseOf } from './base-of.util.ts';
import { playerName } from './player-name.util.ts';

import type { EditorViewInterface } from '../interface/editor-view.interface.ts';
import type { PersonIdType } from '@rondo/contracts';

const labelLimit = 12;

export const playerPrompt = (view: EditorViewInterface, personId: PersonIdType) => {
    const name = playerName(view, personId);
    return {
        base: baseOf(view),
        index: playersOf(view.row.state).indexOf(personId),
        name: escapeHtml(name),
        label: name.length > labelLimit ? `${name.slice(0, labelLimit - 1)}…` : name
    };
};
