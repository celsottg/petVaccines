import { File } from 'expo-file-system';
import * as Print from 'expo-print';

import { photoUri } from './files';
import { buildCardHtml, type CardInput, type CardPhoto } from './pdf';

// A4 at 72 ppi, the unit `expo-print` uses; the default is US Letter.
const PAGE_WIDTH = 595;
const PAGE_HEIGHT = 842;

/** The stored photos are always JPEG (`photos.ts` re-encodes them). `null` when the file cannot be read. */
async function readDataUri(name: string): Promise<string | null> {
  try {
    const base64 = await new File(photoUri(name)).base64();
    return `data:image/jpeg;base64,${base64}`;
  } catch {
    return null;
  }
}

export async function printCard(input: CardInput<{ file: string; vaccinationId: string }>) {
  const photos: CardPhoto[] = [];
  for (const row of input.photos) {
    photos.push({ vaccinationId: row.vaccinationId, dataUri: await readDataUri(row.file) });
  }
  const html = buildCardHtml({ ...input, photos });
  return (await Print.printToFileAsync({ html, width: PAGE_WIDTH, height: PAGE_HEIGHT })).uri;
}
