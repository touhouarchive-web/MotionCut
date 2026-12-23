import type { ID } from './types';

let counter = 0;

/** Unique, short, and free of dots, because ids are parts of dotted property paths. */
export function createId(prefix = 'id'): ID {
  counter = (counter + 1) % 46656;
  const time = Date.now().toString(36);
  const random = Math.floor(Math.random() * 2176782336).toString(36);
  return `${prefix}_${time}${counter.toString(36)}${random}`;
}
