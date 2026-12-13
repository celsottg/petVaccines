import { requireNativeModule } from 'expo';

import { buildCardContent, type CardInput } from './pdf';

// Android WebView may request downloadable fonts even for self-contained HTML.
// Send only the printable fields and local filenames to Android's PdfDocument.
export async function printCard(input: CardInput<{ file: string; vaccinationId: string }>) {
  const pdf = requireNativeModule<{ render: (card: string) => Promise<string> }>('WalletPdf');
  return pdf.render(JSON.stringify(buildCardContent(input)));
}
