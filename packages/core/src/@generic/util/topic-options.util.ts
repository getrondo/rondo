// Telegram refuses a message_thread_id for the General topic, so a group without a bound topic gets none
import { isDefined } from '@rnw-community/shared';

import type { GroupTargetInterface } from '../interface/group-target.interface.ts';

export const topicOptions = ({ topicId }: Pick<GroupTargetInterface, 'topicId'>) =>
    isDefined(topicId) ? { message_thread_id: topicId } : {};
