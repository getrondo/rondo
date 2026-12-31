import { chatRange } from '../constant/chat-range.constant.ts';

export const postIdOf = (chatPlace: number, messageId: number): number => chatPlace * chatRange + messageId;
