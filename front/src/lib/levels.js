// AOS26: abacus levels (Figma question bank): Pre-level, then Level 1 to 8.
// The API stores Pre-level as 0.
export const LEVELS = [0, 1, 2, 3, 4, 5, 6, 7, 8];

export function levelName(level) {
  return level === 0 ? 'Pre-level' : `Level ${level}`;
}

export const LEVEL_OPTIONS = LEVELS.map((l) => ({ value: String(l), label: levelName(l) }));
