import type { ChatButtonType } from '../../@generic/type/chat-button.type.ts';
import type { CommunityIdType } from '@rondo/contracts';

export interface RenderedPostInterface {
    readonly communityId: CommunityIdType;
    readonly content: (memory: string | null) => { readonly html: string; readonly keyboard: readonly (readonly ChatButtonType[])[] };
    readonly refreshAt: Date | null;
}
