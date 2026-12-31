export const compilePatterns = (patterns: readonly string[]): RegExp[] => patterns.map(pattern => new RegExp(pattern, 'iu'));
