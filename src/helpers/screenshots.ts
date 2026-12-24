import fs from 'node:fs/promises';
import path from 'node:path';
import { browser } from '@wdio/globals';
import type { Frameworks } from '@wdio/types';

/**
 * Per-platform screenshot dir, derived from the session itself rather than from
 * config state. Deriving it means concurrent or co-loaded platform configs can't
 * overwrite each other's setting — the directory always matches the device the
 * screenshot came from. Falls back to ./screenshots before a session exists.
 */
function screenshotDir(): string {
  const platform = browser.isAndroid ? 'android' : browser.isIOS ? 'ios' : '';
  return path.resolve(platform ? `./screenshots/${platform}` : './screenshots');
}

function safeName(text: string): string {
  return text.replace(/[^a-z0-9.-]+/gi, '_').slice(0, 80);
}

/**
 * Wired into `afterTest` in wdio.shared.conf.ts.
 *
 * Takes ONE screenshot per failed test, via the WebDriver screenshot command.
 *  - @wdio/allure-reporter listens for that command and attaches the image
 *    to the current test automatically, so we must not attach it ourselves
 *    (that would duplicate it).
 *  - We also write the PNG under screenshots/<platform>/ for local inspection.
 *
 * Must never throw: a hook failure would hide the real test failure.
 */
export async function takeScreenshotOnFailure(
  test: Frameworks.Test,
  _context: unknown,
  result: Frameworks.TestResult,
): Promise<void> {
  if (result.passed) return;

  const fileName = `${safeName(test.file ?? 'spec')}__${safeName(test.title)}__${Date.now()}.png`;
  const dir = screenshotDir();
  const filePath = path.join(dir, fileName);

  try {
    const base64 = await browser.takeScreenshot();
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(filePath, Buffer.from(base64, 'base64'));
  } catch (err) {
    console.warn(`[screenshot] failed to capture ${filePath}:`, err);
  }
}
