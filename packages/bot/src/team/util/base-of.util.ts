import type { TeamsBaseInterface } from '../../@generic/interface/teams-base.interface.ts';
import type { EditorViewInterface } from '../interface/editor-view.interface.ts';

export const baseOf = (view: EditorViewInterface): TeamsBaseInterface => ({
    sessionId: view.row.sessionId,
    version: view.row.version,
    page: view.page
});
