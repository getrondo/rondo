import { MessagePurposeEnum } from '../enum/message-purpose.enum.ts';

import { comms } from './comms.constant.ts';

export const messagePurposeEnum = comms.enum('message_purpose', MessagePurposeEnum);
