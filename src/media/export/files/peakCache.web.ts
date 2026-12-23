/** Browser twin: nothing is kept between visits. */
export async function readPeaks(_uri: string): Promise<Uint8Array | null> {
  return null;
}

export function writePeaks(_uri: string, _bytes: Uint8Array): void {}
