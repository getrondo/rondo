import type { ActionSchema } from '@rondo/contracts';

type NoticeAction = Extract<typeof ActionSchema.Type, { _tag: 'update_session' | 'cancel_session' }>;

export const isNoticeAction = (action: typeof ActionSchema.Type): action is NoticeAction =>
    action._tag === 'update_session' || action._tag === 'cancel_session';
