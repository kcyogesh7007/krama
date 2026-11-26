/**
 * pdfmake 0.3 ships without TypeScript types (and @types/pdfmake describes 0.2).
 * Only the parts we use are declared here; document definitions are plain objects,
 * see https://pdfmake.github.io/docs/0.3/document-definition-object/
 */
declare module 'pdfmake' {
  export interface FontFamily {
    normal: string;
    bold: string;
    italics: string;
    bolditalics: string;
  }
  export interface OutputDocument {
    getBuffer(): Promise<Buffer>;
  }
  const pdfmake: {
    addFonts(fonts: Record<string, FontFamily>): void;
    setUrlAccessPolicy(callback: (url: string) => boolean): void;
    setLocalAccessPolicy(callback: (path: string) => boolean): void;
    createPdf(docDefinition: Record<string, unknown>): OutputDocument;
  };
  export default pdfmake;
}
