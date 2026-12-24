import { $, driver } from '@wdio/globals';
import { BasePage, type PlatformLocator } from './BasePage.ts';

/**
 * Example page object. Locators target the open-source WebdriverIO demo app
 * (https://github.com/webdriverio/native-demo-app). Replace with your own app's
 * accessibility ids.
 *
 * `~foo` = "accessibility id" strategy:
 *   Android -> content-desc,  iOS -> accessibility identifier.
 * Ask developers to set these; it's the one locator that works on both OSes.
 */
export class LoginPage extends BasePage {
  private readonly loginTab = '~Login';
  private readonly emailInput = '~input-email';
  private readonly passwordInput = '~input-password';
  private readonly loginButton = '~button-LOGIN';

  // Example of a platform-specific locator (the native alert differs per OS).
  // The demo app ships its own alert dialog, so the id is app-owned on Android.
  private readonly alertTitle: PlatformLocator = {
    android: 'id=com.wdiodemoapp:id/alert_title',
    ios: '-ios predicate string:type == "XCUIElementTypeStaticText" AND name == "Success"',
  };

  async open() {
    await this.tap(this.loginTab);
    await $(this.emailInput).waitForDisplayed();
  }

  async login(email: string, password: string) {
    await this.type(this.emailInput, email);
    await this.type(this.passwordInput, password);
    // Hide keyboard so it doesn't cover the button
    if (await driver.isKeyboardShown()) await driver.hideKeyboard();
    await this.tap(this.loginButton);
  }

  async successAlertText(): Promise<string> {
    return this.textOf(this.alertTitle);
  }
}
