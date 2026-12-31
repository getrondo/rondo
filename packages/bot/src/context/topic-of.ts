// Telegram also sets message_thread_id on ordinary replies, only is_topic_message marks a topic
import type { MessageType } from '@rondo/telegram';

export const topicOf = (message: MessageType): number | null =>
    message.is_topic_message === true ? (message.message_thread_id ?? null) : null;
