export const defaultGuestPatterns: readonly string[] = [
    '^(?:новый|новенький|новий|новичок|гость|гість|guest|friend|gast|freund|freundin)(?:\\s+(?:человек|игрок|player|\\d+))?$',
    '^(?:друг|подруга|friend|freund|freundin|gast|guest)\\s+(?<host>\\p{L}.*)$',
    '^\\+\\.?\\s*(?<count>\\d{1,2})\\s+(?:с|из|from)\\s'
];
