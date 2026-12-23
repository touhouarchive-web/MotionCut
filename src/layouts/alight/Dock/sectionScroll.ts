import { createContext } from 'react';

/** Scrolls the open section so that this position (dp from the top of its content) is at the top. */
export const SectionScroll = createContext<(y: number) => void>(() => undefined);
