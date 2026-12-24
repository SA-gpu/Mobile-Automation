import { $, driver } from '@wdio/globals';
import { gestures } from '../helpers/gestures.ts';

/**
 * Locators that differ per platform. Prefer a shared accessibility id
 * (`~name`) so you only need ONE value; use this only when you can't.
 */
export interface PlatformLocator {
  android: string;
  ios: string;
}

export abstract class BasePage {
  /** Shared gesture helpers, e.g. `await this.gestures.scrollTo(el)` */
  protected readonly gestures = gestures;

  /** Resolve a locator for the platform the current session runs on. */
  protected pick(locator: string | PlatformLocator): string {
    if (typeof locator === 'string') return locator;
    return driver.isAndroid ? locator.android : locator.ios;
  }

  protected async find(locator: string | PlatformLocator) {
    return $(this.pick(locator));
  }

  protected async tap(locator: string | PlatformLocator) {
    const el = await this.find(locator);
    await el.waitForDisplayed();
    await el.click();
  }

  protected async type(locator: string | PlatformLocator, text: string) {
    const el = await this.find(locator);
    await el.waitForDisplayed();
    await el.setValue(text);
  }

  protected async textOf(locator: string | PlatformLocator): Promise<string> {
    const el = await this.find(locator);
    await el.waitForDisplayed();
    return el.getText();
  }
}
