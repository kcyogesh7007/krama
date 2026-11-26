import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import pdfmake from 'pdfmake';

/**
 * Why pdfmake: pure JavaScript (no headless Chrome in the Docker image) and declarative layouts.
 * We use the built-in Helvetica, so there are no font files to ship. It has no Devanagari, so
 * documents are in English with BS dates in Latin digits (see the plan's risk 5).
 */
const HELVETICA = {
  normal: 'Helvetica',
  bold: 'Helvetica-Bold',
  italics: 'Helvetica-Oblique',
  bolditalics: 'Helvetica-BoldOblique',
};
const STANDARD_FONTS: ReadonlySet<string> = new Set(Object.values(HELVETICA));

pdfmake.addFonts({ Helvetica: HELVETICA });
// Documents contain user-supplied text; never let it make pdfmake fetch URLs or read files.
// pdfmake checks font names against the local policy too, so the built-in names are allowed.
pdfmake.setUrlAccessPolicy(() => false);
pdfmake.setLocalAccessPolicy((path) => STANDARD_FONTS.has(path));

export type PdfDocument = Record<string, unknown> & { content: unknown[] };

export interface RenderedPdf {
  buffer: Buffer;
  sha256: string;
}

@Injectable()
export class PdfService {
  async render(doc: PdfDocument): Promise<RenderedPdf> {
    const buffer = await pdfmake
      .createPdf({ pageSize: 'A4', defaultStyle: { font: 'Helvetica', fontSize: 10 }, ...doc })
      .getBuffer();
    return { buffer, sha256: createHash('sha256').update(buffer).digest('hex') };
  }
}
