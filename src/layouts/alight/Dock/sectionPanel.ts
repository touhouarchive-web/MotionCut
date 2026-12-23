import { createContext } from 'react';

/** What a section can know about the panel it is in. */
export const SectionPanel = createContext<{
  /** Visible height, dp. */
  height: number;
  /** Scrolls so that this position (dp from the top of the content) is at the top. */
  scrollTo: (y: number) => void;
}>({ height: 0, scrollTo: () => undefined });
