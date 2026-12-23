/**
 * Metro stub for unpdf's optional image decoders (OpenJPEG/JBIG2).
 *
 * The app only extracts selectable text from digital PDFs, never renders or
 * extracts embedded images. unpdf's docs note that text-only bundles do not
 * load these decoders; stubbing them keeps ~900 KB of unused decoder code out
 * of the Android bundle.
 */
export default undefined;
