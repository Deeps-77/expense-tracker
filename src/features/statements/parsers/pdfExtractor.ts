import type { PdfTextPage } from './pdfLayout';
import './pdfRuntime';

/**
 * Extracts positioned text items with PDF.js' serverless build. Kept in a
 * separate module so the PDF runtime is loaded only when a PDF is parsed.
 */
export async function extractPdfPages(
  bytes: Uint8Array,
): Promise<PdfTextPage[]> {
  const { extractTextItems, getDocumentProxy } = await import('unpdf');

  // PDF.js takes ownership of the buffer it receives, so pass a fresh copy.
  const pdf = await getDocumentProxy(new Uint8Array(bytes), {
    disableFontFace: true,
    useSystemFonts: true,
    useWasm: false,
    useWorkerFetch: false,
    verbosity: 0,
  });

  try {
    const result = await extractTextItems(pdf);
    return result.items.map((pageItems) => ({
      items: pageItems.map((item) => ({
        height: item.height,
        str: item.str,
        width: item.width,
        x: item.x,
        y: item.y,
      })),
    }));
  } finally {
    await pdf.loadingTask.destroy();
  }
}
