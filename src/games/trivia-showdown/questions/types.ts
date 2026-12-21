/** Question, right answer, then three wrong ones. Choices are shuffled when a game starts. */
export type Q = readonly [question: string, right: string, wrong1: string, wrong2: string, wrong3: string];
export type Bank = { easy: readonly Q[]; medium: readonly Q[]; hard: readonly Q[] };
