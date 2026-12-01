/** Answer IDs are permanent within a poll, never current display positions. */
export interface PollAnswer {
  id: number;
  label: string;
  removed: boolean;
}

export interface PollWithAnswers {
  options: string[];
  optionDefinitions?: PollAnswer[] | null;
}

/** Legacy polls use their original indices as IDs without rewriting votes. */
export function getPollAnswers(poll: PollWithAnswers): PollAnswer[] {
  return poll.optionDefinitions?.map(answer => ({ ...answer })) ??
    poll.options.map((label, id) => ({ id, label, removed: false }));
}

export class PollInputError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

export function validatePollLabels(options: unknown): asserts options is string[] {
  if (!Array.isArray(options) || options.length < 2 || options.length > 6 ||
      options.some(label => typeof label !== "string" || !label.trim())) {
    throw new PollInputError("Please provide between 2 and 6 non-empty poll options.");
  }
  if (new Set(options.map(label => label.trim().toLowerCase())).size !== options.length) {
    throw new PollInputError("Each poll option must have a different answer.");
  }
}

/** Preserve removed answers and never reinterpret a vote after a label edit. */
export function editPollAnswers(
  poll: PollWithAnswers,
  labels: string[],
  requestedIds?: (number | null)[],
): PollAnswer[] {
  validatePollLabels(labels);
  const previous = getPollAnswers(poll);
  const active = previous.filter(answer => !answer.removed);
  if (requestedIds && (requestedIds.length !== labels.length ||
      requestedIds.some(id => id !== null && (!Number.isInteger(id) || !active.some(answer => answer.id === id))) ||
      new Set(requestedIds.filter(id => id !== null)).size !== requestedIds.filter(id => id !== null).length)) {
    throw new PollInputError("This poll has changed. Please reopen the editor and try again.", 409);
  }
  let nextId = Math.max(-1, ...previous.map(answer => answer.id)) + 1;
  const used = new Set<number>();
  const next = labels.map((value, index) => {
    const label = value.trim();
    // Older editors without IDs may match exact text, never array positions.
    const old = requestedIds
      ? active.find(answer => answer.id === requestedIds[index])
      : active.find(answer => answer.label === label && !used.has(answer.id));
    if (old && old.label === label) {
      used.add(old.id);
      return { ...old };
    }
    // A replacement answer is new; retain the old label and its votes.
    return { id: nextId++, label, removed: false };
  });
  return [
    ...next,
    ...previous.filter(answer => !used.has(answer.id)).map(answer => ({ ...answer, removed: true })),
  ];
}
