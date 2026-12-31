import { ChatPurposeEnum } from '../enum/chat-purpose.enum.ts';

import { org } from './org.constant.ts';

export const chatPurposeEnum = org.enum('chat_purpose', ChatPurposeEnum);
