/**
 * Agreement templates are plain text with {{placeholders}} and "# " headings.
 * The API renders them when an agreement is sent; the web app uses the same function for previews.
 */

export const AGREEMENT_PLACEHOLDERS = {
  'student.fullName': "Student's full name",
  'student.phone': "Student's phone",
  'student.email': "Student's email",
  'student.address': "Student's address",
  'org.name': 'Consultancy name',
  'org.legalName': 'Registered company name',
  'org.address': 'Registered address',
  'org.companyRegistrationNumber': 'Company registration number',
  'org.panVatNumber': 'PAN/VAT number',
  'org.ministryRegistrationNumber': 'Ministry registration number',
  'branch.name': 'Branch name',
  'branch.address': 'Branch address',
  'case.number': 'Case number',
  'case.destination': 'Destination country',
  'case.intake': 'Intake (e.g. February 2027)',
  'case.studyLevel': 'Study level',
  'agreement.version': 'Agreement version',
  'agreement.date': 'Date sent (AD)',
  'agreement.dateBs': 'Date sent (BS)',
  'agreement.totalFee': 'Total fees (NPR)',
} as const;

export type AgreementPlaceholder = keyof typeof AGREEMENT_PLACEHOLDERS;
export type AgreementVariables = Record<AgreementPlaceholder, string>;

const PLACEHOLDER = /\{\{\s*([a-zA-Z.]+)\s*\}\}/g;

/** Placeholders used in `body` that we don't know how to fill. */
export function unknownPlaceholders(body: string): string[] {
  const unknown = new Set<string>();
  for (const [, key] of body.matchAll(PLACEHOLDER)) {
    if (!(key! in AGREEMENT_PLACEHOLDERS)) unknown.add(key!);
  }
  return [...unknown];
}

export function renderAgreementText(body: string, vars: Partial<AgreementVariables>): string {
  return body.replace(PLACEHOLDER, (whole, key: string) =>
    key in AGREEMENT_PLACEHOLDERS ? (vars[key as AgreementPlaceholder] ?? '') : whole,
  );
}

export type AgreementBlock =
  { kind: 'heading'; text: string } | { kind: 'paragraph'; text: string };

/** Splits rendered text into headings ("# Title") and paragraphs (separated by blank lines). */
export function agreementBlocks(text: string): AgreementBlock[] {
  return text
    .replace(/\r\n/g, '\n')
    .split(/\n\s*\n/)
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .flatMap((chunk): AgreementBlock[] => {
      const lines = chunk.split('\n');
      const out: AgreementBlock[] = [];
      let para: string[] = [];
      for (const line of lines) {
        if (line.startsWith('# ')) {
          if (para.length) out.push({ kind: 'paragraph', text: para.join('\n') });
          para = [];
          out.push({ kind: 'heading', text: line.slice(2).trim() });
        } else {
          para.push(line);
        }
      }
      if (para.length) out.push({ kind: 'paragraph', text: para.join('\n') });
      return out;
    });
}
