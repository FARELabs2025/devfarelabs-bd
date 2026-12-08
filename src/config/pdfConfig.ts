export const pdfConfig = {
    browserPool: {
      maxBrowsers: process.env.NODE_ENV === 'production' ? 5 : 2,
      maxPagesPerBrowser: process.env.NODE_ENV === 'production' ? 10 : 5,
      browserTimeout: 30000,
      pageTimeout: 8000,
    },
    
    timeouts: {
      contentLoad: 6000,
      pdfGeneration: 5000,
      pageNavigation: 8000,
      pageDefault: 8000,
    },
    
    performance: {
      disableImages: true,
      disableJavaScript: true,
      waitUntil: 'domcontentloaded' as const,
      virtualTimeBudget: 2000,
    },
    
    chromeFlags: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-background-timer-throttling',
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
      '--disable-features=TranslateUI',
      '--disable-default-apps',
      '--no-first-run',
      '--disable-extensions',
      '--disable-plugins',
      '--font-render-hinting=medium',
      '--enable-font-antialiasing',
      // Removed '--disable-images' to allow base64 watermarks
      '--disable-javascript',
      '--virtual-time-budget=2000',
      '--memory-pressure-off',
      '--disable-gpu',
      '--disable-software-rasterizer',
      '--disable-background-networking',
      '--disable-sync',
      '--disable-translate',
      '--hide-scrollbars',
      '--metrics-recording-only',
      '--mute-audio',
      '--safebrowsing-disable-auto-update',
      '--disable-ipc-flooding-protection',
    ],
  };