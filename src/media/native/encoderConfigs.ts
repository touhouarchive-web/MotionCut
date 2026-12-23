/** The phone's answer to "which encoders can do this?", made safe to compare. Pure. */

export type EncoderConfig = {
  encoderName: string;
  hardwareAccelerated: boolean;
  width: number;
  height: number;
  frameRate: number;
  bitRate: number;
};

/**
 * react-native-skia-video types `hardwareAccelerated` as a boolean, but its C++
 * passes a Java boolean (a byte) to jsi::Value, which makes it the NUMBER 0 or 1.
 * The rest of the app relies on the types, so it is converted here.
 */
export function readEncoderConfigs(answer: unknown): EncoderConfig[] {
  if (!Array.isArray(answer)) return [];
  const out: EncoderConfig[] = [];
  for (const raw of answer as (Partial<Record<keyof EncoderConfig, unknown>> | null)[]) {
    if (typeof raw !== 'object' || raw === null || typeof raw.encoderName !== 'string' || !raw.encoderName) continue;
    const width = Number(raw.width);
    const height = Number(raw.height);
    const frameRate = Number(raw.frameRate);
    const bitRate = Number(raw.bitRate);
    if (!(width > 0) || !(height > 0) || !(frameRate > 0) || !(bitRate > 0)) continue;
    out.push({ encoderName: raw.encoderName, hardwareAccelerated: Boolean(raw.hardwareAccelerated), width, height, frameRate, bitRate });
  }
  return out;
}
