import { FileMode } from 'expo-file-system';
import { runOnRuntimeAsync } from 'react-native-worklets';

import { openPcm, type PcmDeps } from '../export/audio/pcm';
import { wavHeader } from '../export/audio/wav';
import { decodeAudio, decodeAudioBytes } from '../native/audio';
import { mediaRuntime } from '../native/runtimes';
import { pieceFrames, renderPiece, sourceSpan, type AudioPlan, type StretchState } from './dsp';
import { bakeFile, openBytes } from './files';
import { abortError } from './queue';
import type { AudioBakeSpec } from './spec';

const pcmDeps: PcmDeps = {
  open: async (uri) => openBytes(uri),
  decodeFile: decodeAudio,
  decodeBytes: (bytes, _extension, sampleRate) => decodeAudioBytes(bytes, sampleRate),
  pause: () => new Promise((resolve) => setTimeout(resolve, 0)),
};

/**
 * Renders a clip's sound to a 16-bit WAV file: about a second at a time, with
 * the number crunching on a background thread.
 */
export async function bakeAudio(
  spec: AudioBakeSpec,
  fileName: string,
  onProgress: (p: number) => void,
  signal: AbortSignal,
): Promise<{ bytes: number; duration: number }> {
  const reader = await openPcm(spec.uri, { duration: spec.fileDuration }, pcmDeps);
  const file = bakeFile(fileName);
  try {
    if (signal.aborted) throw abortError();
    // The first read tells the file's real sample rate and channel count.
    const probe = await reader.read(spec.sourceIn, 0.05);
    const sampleRate = probe.sampleRate;
    const channels = Math.min(2, Math.max(1, probe.channels.length));
    const plan: AudioPlan = {
      sampleRate,
      frames: Math.max(1, Math.round(spec.duration * sampleRate)),
      clip: {
        sourceIn: spec.sourceIn,
        sourceOut: spec.sourceOut,
        speed: spec.speed,
        reversed: spec.reversed,
        duration: spec.duration,
      },
      keepPitch: spec.keepPitch,
      ramp: spec.ramp,
    };
    if (file.exists) file.delete();
    file.create();
    const out = file.open(FileMode.WriteOnly);
    try {
      out.writeBytes(wavHeader(sampleRate, channels, plan.frames));
      const step = pieceFrames(plan);
      let state: StretchState = null;
      for (let from = 0; from < plan.frames; from += step) {
        if (signal.aborted) throw abortError();
        const to = Math.min(plan.frames, from + step);
        const span = sourceSpan(plan, from, to);
        const start = Math.round(span.start * sampleRate) / sampleRate;
        const pcm = await reader.read(start, span.end - start);
        if (pcm.length > 0 && pcm.sampleRate !== sampleRate) throw new Error('The sample rate changes inside this file.');
        // Copies: the arrays may be views onto the decoder's own memory.
        const piece = { channels: pcm.channels.slice(0, 2).map((c) => c.slice()), start };
        while (piece.channels.length < channels) piece.channels.push(piece.channels[0]?.slice() ?? new Float32Array(0));
        const result: ReturnType<typeof renderPiece> = await runOnRuntimeAsync(
          mediaRuntime('audio'),
          renderPiece,
          plan,
          from,
          to,
          piece,
          state,
        );
        state = result.state;
        out.writeBytes(result.bytes);
        onProgress(to / plan.frames);
      }
    } finally {
      out.close();
    }
    return { bytes: file.size, duration: plan.frames / sampleRate };
  } catch (e) {
    if (file.exists) file.delete();
    throw e;
  } finally {
    reader.close();
  }
}
