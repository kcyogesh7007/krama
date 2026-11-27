import { expect, test } from '@playwright/test';
import {
  apiAs,
  call,
  createCase,
  lastEmailTo,
  linkIn,
  setUpAgreements,
  signUpInBrowser,
} from './helpers';

/** The student portal on a phone: magic link, progress, documents to upload, receipts. */
test('a student signs in with a magic link and uploads a requested document', async ({ page }) => {
  // Staff side, set up through the API.
  const owner = await signUpInBrowser(page, 'Portal Education');
  const { token } = await apiAs(page, owner);
  await setUpAgreements(page, token);
  const kase = await createCase(page, token, 'Bikash Rai');
  await call(page, token, 'post', `/cases/${kase.caseId}/requirements`, {
    documentType: 'PASSPORT',
    label: 'Passport (photo page)',
    requiresExpiry: true,
  });
  await page.context().clearCookies();

  // The student asks for a link.
  await page.goto('/portal/login');
  await page.getByLabel('Email').fill(kase.email);
  await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();

  const mail = await lastEmailTo(kase.email);
  await page.goto(linkIn(mail, '/portal/auth?token='));
  await expect(page.getByRole('heading', { name: /Australia/ })).toBeVisible();
  await expect(page.getByText('1 document still needed')).toBeVisible();

  // Upload the passport straight to storage through the presigned URL.
  await page.getByRole('button', { name: 'Upload' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('File').setInputFiles({
    name: 'passport.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\n% test passport scan\n'),
  });
  await dialog.getByLabel('Expiry date').fill('2032-05-01');
  await dialog.getByRole('button', { name: 'Upload' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Being checked')).toBeVisible();
  await expect(page.getByText('Nothing needed from you right now')).toBeVisible();

  // Signing out ends the session.
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/portal\/login/);
  await page.goto('/portal');
  await expect(page).toHaveURL(/\/portal\/login/);
});
