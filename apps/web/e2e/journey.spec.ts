import { expect, test } from '@playwright/test';
import {
  apiAs,
  createCase,
  lastEmailTo,
  linkIn,
  setUpAgreements,
  signUpInBrowser,
} from './helpers';

/**
 * The product's core promise, end to end in a real browser:
 * signup -> case -> blocked at Agreement -> agreement sent -> student acknowledges ->
 * gate opens -> payment with a receipt.
 */
test.describe.serial('signup to payment', () => {
  let ownerEmail: string;
  let token: string;
  let kase: Awaited<ReturnType<typeof createCase>>;

  test('a consultancy signs up and lands on its cases', async ({ page }) => {
    ownerEmail = await signUpInBrowser(page, 'Annapurna Education');
    await expect(page.getByRole('heading', { name: 'Cases', exact: true })).toBeVisible();
    await expect(page.getByText('No cases yet')).toBeVisible();

    ({ token } = await apiAs(page, ownerEmail));
    await setUpAgreements(page, token);
    kase = await createCase(page, token);
  });

  test('the stage stepper blocks the case at Agreement', async ({ page }) => {
    await signIn(page, ownerEmail);
    await page.goto(`/cases/${kase.caseId}`);
    await expect(page.getByRole('heading', { name: 'Aarati Gurung' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Case progress' })).toBeVisible();

    await page.getByRole('button', { name: 'Move to Agreement' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Move case' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();

    // The next step is locked, with the reason, and the button is disabled.
    await expect(page.getByText('Agreement not acknowledged').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Move to Application' })).toBeDisabled();
  });

  test('staff build and send the agreement', async ({ page }) => {
    await signIn(page, ownerEmail);
    await page.goto(`/cases/${kase.caseId}`);
    await page.getByRole('button', { name: 'Create agreement' }).click();

    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Template').selectOption({ label: 'Standard service agreement (v1)' });
    await expect(dialog.getByLabel('Refund policy')).not.toBeEmpty();
    await dialog.getByLabel('Fee 1 amount').fill('50,000');
    await dialog.getByRole('button', { name: 'Add fee' }).click();
    await dialog.getByLabel('Fee 2 description').fill('Visa documentation');
    await dialog.getByLabel('Fee 2 amount').fill('10000.50');
    await expect(dialog.getByText('Total: NPR 60,000.50')).toBeVisible();
    await dialog.getByRole('button', { name: 'Save draft' }).click();
    await expect(dialog).toBeHidden();

    await page.getByRole('button', { name: 'Send to student' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Send to student' }).click();
    await expect(page.getByText(`Sent. ${kase.email} has a link`)).toBeVisible();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Close', exact: true })
      .last()
      .click();
    await expect(page.getByText('Sent to student')).toBeVisible();
  });

  test('the student reads and acknowledges the agreement from the email', async ({ page }) => {
    const mail = await lastEmailTo(kase.email);
    expect(mail.subject).toContain('Your service agreement');
    await page.goto(linkIn(mail, '/agreement?token='));

    await expect(
      page.getByRole('heading', { name: 'Your agreement with Annapurna Education' }),
    ).toBeVisible();
    await expect(page.getByText('NPR 60,000.50').first()).toBeVisible();
    await expect(
      page.getByText('Ministry of Education registration no. 1234/080').first(),
    ).toBeVisible();

    await page.getByLabel(/I have read and understood this agreement/).check();
    await page.getByLabel('Type your full name').fill('Someone Else');
    await page.getByRole('button', { name: 'Confirm agreement' }).click();
    await expect(page.getByRole('alert')).toContainText('Type your full name exactly');

    await page.getByLabel('Type your full name').fill('Aarati Gurung');
    await page.getByRole('button', { name: 'Confirm agreement' }).click();
    await expect(page.getByRole('heading', { name: 'Thank you' })).toBeVisible();
  });

  test('the gate opens and the payment gets a receipt', async ({ page }) => {
    await signIn(page, ownerEmail);
    await page.goto(`/cases/${kase.caseId}`);
    await expect(page.getByText('Acknowledged online by the student')).toBeVisible();

    await page.getByRole('button', { name: 'Move to Application' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Move case' }).click();
    await expect(page.getByRole('button', { name: 'Move to Offer' })).toBeEnabled();

    await page.getByRole('button', { name: 'Record payment' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Amount').fill('25000');
    await dialog.getByLabel('Method').selectOption({ label: 'eSewa' });
    await dialog.getByLabel('Transaction reference').fill('ES-0012345');
    // Double click: the idempotency key makes sure it's recorded once.
    await dialog.getByRole('button', { name: 'Record and issue receipt' }).dblclick();
    await expect(dialog).toBeHidden();

    await expect(page.getByText(/KTM-\d{4}\/\d{2}-000001/)).toBeVisible();
    await expect(page.getByText(/KTM-\d{4}\/\d{2}-000002/)).toHaveCount(0);
    await expect(page.getByText('NPR 35,000.50').first()).toBeVisible(); // outstanding
  });
});

async function signIn(page: import('@playwright/test').Page, email: string) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('correct horse battery');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/cases/);
}
