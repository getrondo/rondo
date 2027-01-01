import { ChatPurposeEnum } from '@rondo/contracts';

import { org } from './org.constant.ts';

export const chatPurposeEnum = org.enum('chat_purpose', ChatPurposeEnum);
