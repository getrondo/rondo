import type { EditorViewInterface } from '../interface/editor-view.interface.ts';
import type { PersonIdType } from '@rondo/contracts';

export const playerName = (view: Pick<EditorViewInterface, 'inputs'>, personId: PersonIdType | null | undefined): string =>
    view.inputs.members.find(member => member.personId === personId)?.displayName ?? '?';
