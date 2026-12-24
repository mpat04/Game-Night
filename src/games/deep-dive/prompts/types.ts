/**
 * Accepted answers, grouped by what they're worth: 10 for the one everybody
 * says, up to 100 for the one hardly anybody thinks of. In each group, answers
 * are separated by ";" and other ways to write the same answer by "|" (the
 * first is the one shown). Capitals, accents, punctuation, a leading "the" and
 * plurals are ignored when checking, so they need no spelling of their own.
 */
export type Tiers = Partial<Record<10 | 20 | 30 | 40 | 50 | 60 | 70 | 80 | 90 | 100, string>>;
export type Bank = [text: string, tiers: Tiers][];
