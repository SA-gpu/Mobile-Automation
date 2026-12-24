import { driver } from '@wdio/globals';
import type { ChainablePromiseElement } from 'webdriverio';

/**
 * Mobile gesture helpers. Built on WebdriverIO's native mobile commands, which
 * map onto Appium driver gestures on both UiAutomator2 (Android) and
 * XCUITest (iOS), so one implementation works on both.
 *
 * Scrolling/swiping is distance-based and flaky by nature. Prefer
 * accessibility-id locators and `scrollIntoView` over raw coordinate swipes.
 */

export type Direction = 'up' | 'down' | 'left' | 'right';

/** Accept both a `$()` chainable and an already-awaited element. */
type ElementLike = ChainablePromiseElement | WebdriverIO.Element;

const resolve = async (el: ElementLike): Promise<WebdriverIO.Element> => await el;

/** Slow, exact gesture timing (ms) so animations can settle. */
const SWIPE_DURATION = 400;

export const gestures = {
  /**
   * Swipe the screen in a direction. `percent` (0..1) controls how far.
   * Avoids the very edges so it doesn't pull down the notification shade
   * (Android) or the Control Center (iOS).
   */
  async swipe(direction: Direction, percent = 0.6): Promise<void> {
    await driver.swipe({ direction, percent, duration: SWIPE_DURATION });
  },

  /** Swipe within a specific scrollable container (a list, a sheet, ...). */
  async swipeIn(
    scrollableElement: ElementLike,
    direction: Direction,
    percent = 0.6,
  ): Promise<void> {
    await driver.swipe({ scrollableElement: await resolve(scrollableElement), direction, percent, duration: SWIPE_DURATION });
  },

  /**
   * Scroll until `element` is visible. This handles the "is it off-screen?"
   * case better than manual swipes: the driver keeps scrolling up to
   * `maxScrolls` times.
   */
  async scrollTo(
    element: ElementLike,
    direction: Direction = 'down',
    maxScrolls = 10,
  ): Promise<void> {
    await (await resolve(element)).scrollIntoView({ direction, maxScrolls, duration: SWIPE_DURATION });
  },

  /** Tap at absolute screen coordinates. Only when no locator exists. */
  async tapAt(x: number, y: number): Promise<void> {
    await driver.tap({ x, y });
  },

  /** Long-press an element (opens context menus, enters selection mode). */
  async longPress(element: ElementLike, duration = 1500): Promise<void> {
    await (await resolve(element)).longPress({ duration });
  },

  /** Drag `element` onto `targetElement` (or absolute coordinates). */
  async dragTo(
    element: ElementLike,
    target: ElementLike | { x: number; y: number },
    duration = 1000,
  ): Promise<void> {
    const destination = 'x' in target ? target : await resolve(target);
    await (await resolve(element)).dragAndDrop(destination, { duration });
  },

  /** Pinch in on an element (zoom out), e.g. on a map or an image. */
  async pinch(element: ElementLike, scale = 0.5): Promise<void> {
    await (await resolve(element)).pinch({ scale, duration: 1000 });
  },

  /** Zoom out from an element (zoom in). */
  async zoom(element: ElementLike, scale = 0.5): Promise<void> {
    await (await resolve(element)).zoom({ scale, duration: 1000 });
  },

  /** Pull-to-refresh: swipe down from near the top of the content. */
  async pullToRefresh(): Promise<void> {
    await driver.swipe({ direction: 'down', percent: 0.5, duration: 800 });
  },

  /** Go back without a header button. Android has a real back key; iOS swipes from the edge. */
  async goBack(): Promise<void> {
    if (driver.isAndroid) {
      await driver.back();
    } else {
      // Edge swipe: start at the left edge, move right.
      await driver.swipe({ from: { x: 10, y: 400 }, to: { x: 300, y: 400 }, duration: SWIPE_DURATION });
    }
  },
};
