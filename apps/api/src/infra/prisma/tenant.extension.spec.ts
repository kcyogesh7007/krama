import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  diff,
  GLOBAL_MODELS,
  scopeArgs,
  TENANT_MODELS,
  TenantIsolationError,
} from './tenant.extension';

const ORG_A = '11111111-1111-1111-1111-111111111111';
const ORG_B = '22222222-2222-2222-2222-222222222222';

describe('tenant extension: model classification', () => {
  // If this fails, you added a model to schema.prisma without classifying it.
  it('classifies every model in schema.prisma', () => {
    const schema = readFileSync(join(__dirname, '../../../prisma/schema.prisma'), 'utf8');
    const models = [...schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)].map((m) => ({
      name: m[1]!,
      hasOrgId: /^\s+organizationId\s/m.test(m[2]!),
    }));
    expect(models.length).toBeGreaterThan(0);

    for (const model of models) {
      if (model.name === 'Organization') continue;
      if (model.hasOrgId) {
        expect({ model: model.name, tenant: TENANT_MODELS.has(model.name) }).toEqual({
          model: model.name,
          tenant: true,
        });
      } else {
        expect({ model: model.name, global: GLOBAL_MODELS.has(model.name) }).toEqual({
          model: model.name,
          global: true,
        });
      }
    }
  });
});

describe('tenant extension: scopeArgs', () => {
  it('adds organizationId to reads', () => {
    expect(scopeArgs('Branch', 'findMany', { where: { archivedAt: null } }, ORG_A)).toEqual({
      where: { archivedAt: null, organizationId: ORG_A },
    });
    expect(scopeArgs('Branch', 'findMany', {}, ORG_A)).toEqual({
      where: { organizationId: ORG_A },
    });
  });

  it('adds organizationId to findUnique, update and delete', () => {
    for (const op of ['findUnique', 'update', 'delete', 'updateMany', 'deleteMany', 'count']) {
      expect(scopeArgs('User', op, { where: { id: 'x' } }, ORG_A).where).toEqual({
        id: 'x',
        organizationId: ORG_A,
      });
    }
  });

  it('stamps organizationId on create and createMany', () => {
    expect(scopeArgs('Branch', 'create', { data: { name: 'KTM' } }, ORG_A).data).toEqual({
      name: 'KTM',
      organizationId: ORG_A,
    });
    expect(
      scopeArgs('Branch', 'createMany', { data: [{ name: 'A' }, { name: 'B' }] }, ORG_A).data,
    ).toEqual([
      { name: 'A', organizationId: ORG_A },
      { name: 'B', organizationId: ORG_A },
    ]);
  });

  it('refuses to create rows in another organisation', () => {
    expect(() => scopeArgs('Branch', 'create', { data: { organizationId: ORG_B } }, ORG_A)).toThrow(
      TenantIsolationError,
    );
  });

  it('refuses to move rows to another organisation', () => {
    expect(() =>
      scopeArgs('User', 'update', { where: { id: 'x' }, data: { organizationId: ORG_B } }, ORG_A),
    ).toThrow(TenantIsolationError);
  });

  it('refuses explicit queries for another organisation', () => {
    expect(() =>
      scopeArgs('User', 'findMany', { where: { organizationId: ORG_B } }, ORG_A),
    ).toThrow(TenantIsolationError);
  });

  it('scopes the Organization model by its own id', () => {
    expect(scopeArgs('Organization', 'findFirst', {}, ORG_A).where).toEqual({ id: ORG_A });
    // Asking for another org's id matches nothing (id = B AND id = A).
    expect(scopeArgs('Organization', 'findUnique', { where: { id: ORG_B } }, ORG_A).where).toEqual({
      id: ORG_B,
      AND: [{ id: ORG_A }],
    });
  });

  it('fails closed for models nobody classified', () => {
    expect(() => scopeArgs('Mystery', 'findMany', {}, ORG_A)).toThrow(TenantIsolationError);
  });
});

describe('tenant extension: audit diff', () => {
  it('keeps only changed fields and ignores updatedAt', () => {
    expect(
      diff({ name: 'A', code: 'KTM', updatedAt: 1 }, { name: 'B', code: 'KTM', updatedAt: 2 }),
    ).toEqual({ before: { name: 'A' }, after: { name: 'B' } });
  });

  it('returns null when nothing changed', () => {
    expect(diff({ name: 'A' }, { name: 'A' })).toBeNull();
  });

  it('never stores secrets', () => {
    expect(diff({ passwordHash: 'old' }, { passwordHash: 'new' })).toEqual({
      before: { passwordHash: '[redacted]' },
      after: { passwordHash: '[redacted]' },
    });
  });
});
