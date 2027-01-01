const entities: Readonly<Record<string, string>> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"' };

export const plainText = (html: string, trim = true): string => {
    const visible = html
        .split(/<[^<>]*>/u)
        .join('')
        .replaceAll(/&(?:amp|lt|gt|quot);/gu, entity => entities[entity] ?? entity);
    return trim ? visible.trim() : visible;
};
