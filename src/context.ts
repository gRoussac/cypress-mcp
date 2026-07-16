/**
 * Browser context singleton for automation tools.
 * Uses playwright-core to manage a long-lived browser instance.
 */
import {
  chromium,
  firefox,
  webkit,
  Browser,
  BrowserContext,
  Page,
  ConsoleMessage,
} from "playwright-core";
import type { CypressMcpConfig } from "./types.js";

export type ConsoleLevel = "error" | "warning" | "info" | "debug";

export interface CapturedConsoleMessage {
  type: string;
  text: string;
  location?: string;
}

let browser: Browser | null = null;
let context: BrowserContext | null = null;
let page: Page | null = null;
/** Headless flag used for the currently launched browser process. */
let launchedHeadless: boolean | null = null;

let currentConfig: CypressMcpConfig = {};

/** All console messages for the current browser session. */
const sessionConsoleMessages: CapturedConsoleMessage[] = [];
/** Messages since the last navigation (cleared on each goto). */
let navigationConsoleMessages: CapturedConsoleMessage[] = [];

const LEVEL_RANK: Record<ConsoleLevel, number> = {
  error: 0,
  warning: 1,
  info: 2,
  debug: 3,
};

function mapConsoleTypeToLevel(type: string): ConsoleLevel {
  switch (type) {
    case "error":
      return "error";
    case "warning":
      return "warning";
    case "debug":
      return "debug";
    default:
      return "info";
  }
}

function captureConsoleMessage(msg: ConsoleMessage): void {
  const entry: CapturedConsoleMessage = {
    type: msg.type(),
    text: msg.text(),
  };
  const loc = msg.location();
  if (loc.url) {
    entry.location = `${loc.url}:${loc.lineNumber ?? 0}`;
  }
  sessionConsoleMessages.push(entry);
  navigationConsoleMessages.push(entry);
}

export function setConfig(config: CypressMcpConfig): void {
  currentConfig = config;
}

export function getHeadless(): boolean {
  return currentConfig.headless ?? true;
}

/**
 * Updates the default headless setting. Does not relaunch an open browser;
 * pass headed to getPage / navigate to apply immediately.
 */
export function setHeadless(headless: boolean): void {
  currentConfig = { ...currentConfig, headless };
}

/** Chromium args: fixed en-US locale, maximized window, no restore/crash bubbles, no Translate UI. */
const CHROMIUM_LAUNCH_ARGS = [
  "--test-type",
  "--lang=en-US",
  "--accept-lang=en-US",
  "--start-maximized",
  "--hide-crash-restore-bubble",
  "--disable-session-crashed-bubble",
  "--disable-features=Translate,TranslateUI,TranslatePhraseCapture,AdaptiveButtonInTopToolbarGoogleTranslate,LanguageDetectionMaxLength",
];

async function launchBrowser(headless: boolean): Promise<Browser> {
  const browserType = currentConfig.browser ?? "chromium";
  const launchOptions = {
    headless,
    ...(currentConfig.executablePath
      ? { executablePath: currentConfig.executablePath }
      : {}),
  };

  switch (browserType) {
    case "firefox":
      return firefox.launch(launchOptions);
    case "webkit":
      return webkit.launch(launchOptions);
    default:
      return chromium.launch({
        ...launchOptions,
        args: CHROMIUM_LAUNCH_ARGS,
      });
  }
}

export interface GetPageOptions {
  /** When set, relaunch if the open browser uses a different headless mode. */
  headed?: boolean;
}

export async function getPage(options: GetPageOptions = {}): Promise<Page> {
  const wantHeadless =
    options.headed !== undefined ? !options.headed : getHeadless();

  if (options.headed !== undefined) {
    setHeadless(wantHeadless);
  }

  const needsRelaunch =
    browser !== null &&
    browser.isConnected() &&
    launchedHeadless !== null &&
    launchedHeadless !== wantHeadless;

  if (needsRelaunch) {
    await closeBrowser();
  }

  if (page && !page.isClosed()) {
    return page;
  }

  if (!browser || !browser.isConnected()) {
    browser = await launchBrowser(wantHeadless);
    launchedHeadless = wantHeadless;
  }

  if (!context) {
    context = await browser.newContext({
      // null = use the real window size (pairs with --start-maximized)
      viewport: null,
      locale: "en-US",
    });
  }

  page = await context.newPage();
  page.on("console", captureConsoleMessage);
  return page;
}

/** Clear the per-navigation console buffer (call before/after goto). */
export function clearNavigationConsoleMessages(): void {
  navigationConsoleMessages = [];
}

export function getConsoleMessages(options: {
  level?: ConsoleLevel;
  all?: boolean;
}): CapturedConsoleMessage[] {
  const level = options.level ?? "info";
  const source = options.all
    ? sessionConsoleMessages
    : navigationConsoleMessages;
  const maxRank = LEVEL_RANK[level];
  return source.filter(
    (m) => LEVEL_RANK[mapConsoleTypeToLevel(m.type)] <= maxRank,
  );
}

export async function getCurrentPage(): Promise<Page | null> {
  if (page && !page.isClosed()) return page;
  return null;
}

export async function closeBrowser(): Promise<void> {
  try {
    await page?.close();
    await context?.close();
    await browser?.close();
  } catch {
    // ignore cleanup errors
  } finally {
    page = null;
    context = null;
    browser = null;
    launchedHeadless = null;
    sessionConsoleMessages.length = 0;
    navigationConsoleMessages = [];
  }
}

export function getBrowserStatus(): {
  connected: boolean;
  url?: string;
} {
  if (!browser || !browser.isConnected()) {
    return { connected: false };
  }
  return {
    connected: true,
    url: page?.url(),
  };
}
