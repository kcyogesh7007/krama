import { agreementBlocks, renderAgreementText, unknownPlaceholders } from './agreement-text.js';
import { agreementTemplateSchema } from './schemas/compliance.js';
import { STARTER_AGREEMENT_TEMPLATE, STARTER_CHECKLISTS } from './starters.js';
import { checklistTemplateSchema } from './schemas/compliance.js';

describe('agreement text', () => {
  it('fills known placeholders, with or without spaces', () => {
    expect(
      renderAgreementText('Dear {{student.fullName}}, case {{ case.number }}.', {
        'student.fullName': 'Aarati Gurung',
        'case.number': 'C-00001',
      }),
    ).toBe('Dear Aarati Gurung, case C-00001.');
  });

  it('leaves unknown placeholders visible and reports them', () => {
    expect(renderAgreementText('{{student.nickname}}', {})).toBe('{{student.nickname}}');
    expect(unknownPlaceholders('{{student.fullName}} {{student.nickname}} {{foo}}')).toEqual([
      'student.nickname',
      'foo',
    ]);
  });

  it('rejects templates that use unknown placeholders', () => {
    const result = agreementTemplateSchema.safeParse({
      ...STARTER_AGREEMENT_TEMPLATE,
      body: `${STARTER_AGREEMENT_TEMPLATE.body}\n{{student.nickname}}`,
    });
    expect(result.success).toBe(false);
  });

  it('splits headings and paragraphs', () => {
    expect(agreementBlocks('# One\nFirst para\n\nSecond\npara\n# Two\nThird')).toEqual([
      { kind: 'heading', text: 'One' },
      { kind: 'paragraph', text: 'First para' },
      { kind: 'paragraph', text: 'Second\npara' },
      { kind: 'heading', text: 'Two' },
      { kind: 'paragraph', text: 'Third' },
    ]);
  });

  it('ships valid starters', () => {
    expect(agreementTemplateSchema.safeParse(STARTER_AGREEMENT_TEMPLATE).success).toBe(true);
    for (const c of STARTER_CHECKLISTS) {
      expect(checklistTemplateSchema.safeParse(c).success).toBe(true);
    }
  });
});
