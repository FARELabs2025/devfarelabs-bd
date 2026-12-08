import fs from "fs";
import puppeteer, { Browser } from "puppeteer";
import logger from "../../utils/logger";
import { pdfConfig } from "../../config/pdfConfig";

function chromeExecutablePath(): string | undefined {
  if (process.env.PUPPETEER_EXECUTABLE_PATH) return process.env.PUPPETEER_EXECUTABLE_PATH;
  if (process.platform === "darwin") {
    const macChrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
    if (fs.existsSync(macChrome)) return macChrome;
  }
  return undefined;
}

interface BrowserPoolConfig {
  maxBrowsers: number;
  maxPagesPerBrowser: number;
  browserTimeout: number;
  pageTimeout: number;
}

class BrowserPool {
  private browsers: Browser[] = [];
  private activeBrowsers: Map<Browser, number> = new Map();
  private config: BrowserPoolConfig;
  private isInitialized = false;

  constructor(config: BrowserPoolConfig) {
    this.config = config;
  }

  async initialize(): Promise<void> {
    if (this.isInitialized) return;

    logger.info("Initializing browser pool", {
      service: "BrowserPool",
      maxBrowsers: this.config.maxBrowsers,
    });

    for (let i = 0; i < this.config.maxBrowsers; i++) {
      const browser = await this.createBrowser();
      this.browsers.push(browser);
      this.activeBrowsers.set(browser, 0);
    }

    this.isInitialized = true;
    logger.info("Browser pool initialized successfully", {
      service: "BrowserPool",
      browserCount: this.browsers.length,
    });
  }

  private async createBrowser(): Promise<Browser> {
    const executablePath = chromeExecutablePath();
    return await puppeteer.launch({
      headless: true,
      args: pdfConfig.chromeFlags,
      timeout: this.config.browserTimeout,
      protocolTimeout: this.config.browserTimeout,
      ...(executablePath ? { executablePath } : {}),
    });
  }

  private isBrowserConnected(browser: Browser): boolean {
    try {
      return browser.isConnected() && browser.process() !== null;
    } catch {
      return false;
    }
  }

  private async replaceDisconnectedBrowser(oldBrowser: Browser): Promise<Browser> {
    logger.warn("Replacing disconnected browser", {
      service: "BrowserPool",
    });

    try {
      // Remove old browser from pool
      const index = this.browsers.indexOf(oldBrowser);
      if (index !== -1) {
        this.browsers.splice(index, 1);
      }
      this.activeBrowsers.delete(oldBrowser);

      // Try to close old browser gracefully
      try {
        if (this.isBrowserConnected(oldBrowser)) {
          await oldBrowser.close();
        }
      } catch (error) {
        // Ignore errors when closing disconnected browser
        logger.warn("Error closing disconnected browser", {
          service: "BrowserPool",
          error: error instanceof Error ? error.message : String(error),
        });
      }

      // Create new browser
      const newBrowser = await this.createBrowser();
      this.browsers.push(newBrowser);
      this.activeBrowsers.set(newBrowser, 0);

      return newBrowser;
    } catch (error) {
      logger.error("Error replacing disconnected browser", {
        service: "BrowserPool",
        error: error instanceof Error ? error.message : String(error),
      });
      throw error;
    }
  }

  async getBrowser(): Promise<Browser> {
    if (!this.isInitialized) {
      await this.initialize();
    }

    let selectedBrowser: Browser | null = null;
    let minPages = Infinity;

    // First pass: find available browser
    for (const [browser, pageCount] of this.activeBrowsers) {
      // Check if browser is still connected
      if (!this.isBrowserConnected(browser)) {
        logger.warn("Found disconnected browser, will replace", {
          service: "BrowserPool",
        });
        // Replace disconnected browser
        await this.replaceDisconnectedBrowser(browser);
        continue;
      }

      if (pageCount < this.config.maxPagesPerBrowser && pageCount < minPages) {
        selectedBrowser = browser;
        minPages = pageCount;
      }
    }

    // If no browser found, try to create a new one if under max limit
    if (!selectedBrowser) {
      if (this.browsers.length < this.config.maxBrowsers) {
        logger.info("Creating additional browser for pool", {
          service: "BrowserPool",
          currentCount: this.browsers.length,
          maxBrowsers: this.config.maxBrowsers,
        });
        selectedBrowser = await this.createBrowser();
        this.browsers.push(selectedBrowser);
        this.activeBrowsers.set(selectedBrowser, 0);
        minPages = 0;
      } else {
        throw new Error("No available browsers in pool");
      }
    }

    // Double-check browser is still connected before returning
    if (!this.isBrowserConnected(selectedBrowser)) {
      selectedBrowser = await this.replaceDisconnectedBrowser(selectedBrowser);
      minPages = 0;
    }

    this.activeBrowsers.set(selectedBrowser, minPages + 1);
    return selectedBrowser;
  }

  releaseBrowser(browser: Browser): void {
    // Check if browser is still in pool (might have been replaced)
    if (!this.browsers.includes(browser)) {
      logger.warn("Attempted to release browser not in pool", {
        service: "BrowserPool",
      });
      return;
    }

    // Check if browser is still connected
    if (!this.isBrowserConnected(browser)) {
      logger.warn("Attempted to release disconnected browser", {
        service: "BrowserPool",
      });
      // Remove disconnected browser from pool
      const index = this.browsers.indexOf(browser);
      if (index !== -1) {
        this.browsers.splice(index, 1);
      }
      this.activeBrowsers.delete(browser);
      return;
    }

    const currentCount = this.activeBrowsers.get(browser) || 0;
    this.activeBrowsers.set(browser, Math.max(0, currentCount - 1));
  }

  async shutdown(): Promise<void> {
    logger.info("Shutting down browser pool", {
      service: "BrowserPool",
      browserCount: this.browsers.length,
    });

    for (const browser of this.browsers) {
      try {
        await browser.close();
      } catch (error) {
        logger.error("Error closing browser", {
          service: "BrowserPool",
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    this.browsers = [];
    this.activeBrowsers.clear();
    this.isInitialized = false;
  }

  getStats() {
    return {
      totalBrowsers: this.browsers.length,
      activeBrowsersWithPages: Array.from(this.activeBrowsers.entries()).map(
        ([, pageCount]) => pageCount
      ),
      isInitialized: this.isInitialized,
    };
  }
}

const browserPoolConfig: BrowserPoolConfig = pdfConfig.browserPool;

export const browserPool = new BrowserPool(browserPoolConfig);

export { BrowserPool, BrowserPoolConfig };