import { expect } from '@wdio/globals';
import { LoginPage } from '../../src/pages/LoginPage.ts';

describe('Login @smoke', () => {
  const loginPage = new LoginPage();

  beforeEach(async () => {
    await loginPage.open();
  });

  it('logs in with valid credentials', async () => {
    await loginPage.login('test@example.com', 'Password123!');
    // Demo app shows a native "Success" alert on valid input
    await expect(await loginPage.successAlertText()).toContain('Success');
  });
});
