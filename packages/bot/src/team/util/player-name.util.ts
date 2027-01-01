import type { EditorViewInterface } from '../interface/editor-view.interface.ts';

export const playerName = (view: Pick<EditorViewInterface, 'inputs'>, personId: string): string =>
    view.inputs.members.find(member => member.personId === personId)?.displayName ?? '?';
