import { eq, inArray } from 'drizzle-orm';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import { db } from '@/db/client';
import { attachments, pets, vaccinations } from '@/db/schema';
import { readToday } from '@/services/deviceClock';

import { pdfFileName } from './pdf';
import { printCard } from './printCard';
import { cardLabels } from './pdfLabels';
import { SHARING_UNAVAILABLE } from './sharingError';

/** Error messages the screen tells apart from a generic failure. */
export const PET_NOT_FOUND = 'PET_NOT_FOUND';
export { SHARING_UNAVAILABLE };

// The files are only copies in the cache; failing to delete one must never fail the export.
function removeQuietly(file: File) {
  try {
    if (file.exists) file.delete();
  } catch {
    // The system clears the cache on its own.
  }
}

/**
 * Deletes the exports of earlier runs. The shared file is left in the cache after
 * sharing (the receiving app may still be reading it), so the next export clears it.
 */
function removeEarlierExports() {
  try {
    for (const entry of Paths.cache.list()) {
      if (entry instanceof File && /^carteira-.*\.pdf$/.test(entry.name)) removeQuietly(entry);
    }
  } catch {
    // Nothing to clean, or the cache cannot be listed: the export goes on.
  }
}

/**
 * Builds the PDF of a pet's wallet (all applications and the proof photos) on
 * the device and opens the system share sheet with it. A photo that cannot be
 * read is replaced by a line in the PDF. Rejects with `PET_NOT_FOUND`,
 * `SHARING_UNAVAILABLE` (checked first, before any work) or the underlying error.
 */
export async function exportPetPdf(petId: string): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) throw new Error(SHARING_UNAVAILABLE);

  const pet = db.select().from(pets).where(eq(pets.id, petId)).get();
  if (!pet) throw new Error(PET_NOT_FOUND);
  const records = db.select().from(vaccinations).where(eq(vaccinations.petId, petId)).all();
  const rows = records.length
    ? db
        .select()
        .from(attachments)
        .where(
          inArray(
            attachments.vaccinationId,
            records.map((record) => record.id),
          ),
        )
        .all()
        .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1))
    : [];

  const generatedOn = readToday();
  removeEarlierExports();
  const photos = rows.map(({ vaccinationId, file }) => ({ vaccinationId, file }));
  const uri = await printCard({ pet, vaccinations: records, photos, generatedOn, labels: cardLabels() });
  const printed = new File(uri);
  const target = new File(Paths.cache, pdfFileName(pet.name, generatedOn));
  // `move()` repoints `printed` at `target`'s URI on success, so cleaning up a later failure by
  // `printed` would delete `target` instead; the original URI is kept for that case.
  const printedUri = printed.uri;
  try {
    // The renderer returns a temporary file. Give it a readable name for sharing.
    removeQuietly(target);
    await printed.move(target);
    await Sharing.shareAsync(target.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf' });
    // Shared successfully: `target` is left in the cache for the receiving app to keep reading,
    // and the next export's `removeEarlierExports()` clears it.
  } catch (failure) {
    removeQuietly(new File(printedUri));
    removeQuietly(target);
    throw failure;
  }
}
