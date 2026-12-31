import { escapeHtml } from './escape-html.util.ts';

export const mentionHtml = (tgUserId: bigint, name: string): string => `<a href="tg://user?id=${tgUserId}">${escapeHtml(name)}</a>`;
