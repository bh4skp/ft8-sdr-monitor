import fs from 'node:fs/promises';

/**
 * Writes a standard 16-bit signed PCM mono WAV file (default 12000 Hz for WSJT-X jt9).
 */
export async function writeMonoPcm16Wav(
  filePath: string,
  samples: Int16Array,
  sampleRate = 12000
): Promise<void> {
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);
  const dataByteLength = samples.byteLength;

  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + dataByteLength, 4);
  header.write('WAVE', 8, 'ascii');

  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16); // PCM fmt chunk size
  header.writeUInt16LE(1, 20); // AudioFormat = 1 (PCM)
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);

  header.write('data', 36, 'ascii');
  header.writeUInt32LE(dataByteLength, 40);

  const pcmBuffer = Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength);
  await fs.writeFile(filePath, Buffer.concat([header, pcmBuffer]));
}
