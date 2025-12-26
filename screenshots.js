const { chromium, firefox, webkit } = require('playwright');
const fs = require('fs').promises;
const path = require('path');
const readline = require('readline');

// Configuration
const CONFIG = {
  timeout: 90000, // 90 seconds
  stabilityWait: 10000, // 10 seconds after load
  maxRetries: 3,
  parallelBatches: 4, // Reduce concurrency for stability
  cookieSettings: {
    acceptButton: '#onetrust-accept-btn-handler',
    waitAfterAccept: 2000, // ms to wait after accepting cookies
    maxWaitForButton: 10000 // max time to wait for the accept button to appear
  },
  removeSelectors: [
    '#onetrust-banner-sdk',
    '.ot-sdk-container',
    '.ot-sdk-row',
    '#uniweb--sdk-root',
    '.ot-banner-container',
    '.onetrust-pc-dark-filter',
    '.ot-sdk-show-settings',
    '#onetrust-policy-text',
    '.onetrust-close-btn-handler'
  ],
  screenshots: {
    production: './screenshots/production',
    stage: './screenshots/stage'
  },
  urls: {
    production: './Production_urls.json',
    stage: './Stage_urls.json'
  }
};

// Device configurations
const DEVICES = {
  desktop: { viewport: { width: 1366, height: 768 } },
  tablet: { viewport: { width: 834, height: 1194 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  mobile: { viewport: { width: 430, height: 932 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 }
};

const USER_AGENTS = {

  chromium: {
    desktop: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36',
    tablet: 'Mozilla/5.0 (Linux; Android 10; SM-T865) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36',
    mobile: 'Mozilla/5.0 (Linux; Android 10; Pixel 5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36'
  },
  
  firefox: {
    desktop: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:143.0) Gecko/20100101 Firefox/143.0',
    tablet: 'Mozilla/5.0 (Android 16; Tablet; rv:143.0) Gecko/143.0 Firefox/143.0',
    mobile: 'Mozilla/5.0 (Android 16; Mobile; rv:143.0) Gecko/143.0 Firefox/143.0'
  },
  
  webkit: {
    desktop: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
    tablet: 'Mozilla/5.0 (iPad; CPU OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1',
    mobile: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1'
  }
};

// Selection helpers
const BROWSER_OPTIONS = ['chromium', 'firefox', 'webkit'];
const BROWSER_LABELS = ['1.Chrome', '2.Firefox', '3.safari'];
const DEVICE_OPTIONS = ['desktop', 'tablet', 'mobile'];
const DEVICE_LABELS = ['1.desktop', '2.tablet', '3.mobile'];

function normalizeBrowser(input) {
  const value = String(input || '').toLowerCase().trim();
  if (value === '1' || value === 'chrome' || value === 'chromium') return { key: 'chromium', label: BROWSER_LABELS[0] };
  if (value === '2' || value === 'firefox') return { key: 'firefox', label: BROWSER_LABELS[1] };
  if (value === '3' || value === 'safari' || value === 'webkit') return { key: 'webkit', label: BROWSER_LABELS[2] };
  const idx = BROWSER_OPTIONS.indexOf(value);
  if (idx >= 0) return { key: BROWSER_OPTIONS[idx], label: BROWSER_LABELS[idx] };
  return { key: '', label: '' };
}

function normalizeDevice(input) {
  const value = String(input || '').toLowerCase().trim();
  if (value === '1' || value === 'desktop') return { key: 'desktop', label: DEVICE_LABELS[0] };
  if (value === '2' || value === 'tablet') return { key: 'tablet', label: DEVICE_LABELS[1] };
  if (value === '3' || value === 'mobile' || value === 'phone') return { key: 'mobile', label: DEVICE_LABELS[2] };
  const idx = DEVICE_OPTIONS.indexOf(value);
  if (idx >= 0) return { key: DEVICE_OPTIONS[idx], label: DEVICE_LABELS[idx] };
  return { key: '', label: '' };
}

// Utility: Create readline interface
function createInterface() {
  return readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });
}

// Utility: Prompt user for input
function prompt(question) {
  const rl = createInterface();
  return new Promise(resolve => {
    rl.question(question, answer => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

// Utility: Clean old screenshots
async function cleanScreenshots() {
  console.log('🧹 Cleaning old screenshots...');
  try {
    await fs.rm(CONFIG.screenshots.production, { recursive: true, force: true });
    await fs.rm(CONFIG.screenshots.stage, { recursive: true, force: true });
    console.log('✅ Old screenshots cleaned');
  } catch (error) {
    console.log('⚠️  No old screenshots to clean');
  }
}

// Utility: Create directories
async function createDirectories() {
  await fs.mkdir(CONFIG.screenshots.production, { recursive: true });
  await fs.mkdir(CONFIG.screenshots.stage, { recursive: true });
  console.log('📁 Screenshot directories created');
}

// Utility: Load URLs from JSON files
async function loadUrls() {
  try {
    const prodData = await fs.readFile(CONFIG.urls.production, 'utf8');
    const stageData = await fs.readFile(CONFIG.urls.stage, 'utf8');
    
    const prodUrls = JSON.parse(prodData);
    const stageUrls = JSON.parse(stageData);
    
    // Handle both array and object formats
    const prodArray = Array.isArray(prodUrls) ? prodUrls : prodUrls.urls || Object.values(prodUrls);
    const stageArray = Array.isArray(stageUrls) ? stageUrls : stageUrls.urls || Object.values(stageUrls);
    
    if (prodArray.length !== stageArray.length) {
      console.warn(`⚠️  Warning: Mismatch in URL counts (Prod: ${prodArray.length}, Stage: ${stageArray.length})`);
    }
    
    return { production: prodArray, stage: stageArray };
  } catch (error) {
    console.error('❌ Error loading URLs:', error.message);
    throw error;
  }
}

// Utility: Generate short filename from URL (returns WITHOUT extension)
function generateFilename(url, index) {
  try {
    const urlObj = new URL(url);
    let pathname = urlObj.pathname.replace(/^\/|\/$/g, '').replace(/\//g, '_');
    if (!pathname || pathname === '') {
      pathname = 'home';
    }
    // Remove characters invalid for filenames on Windows/macOS/Linux
    pathname = pathname.replace(/[^A-Za-z0-9._-]+/g, '_');
    const prefix = `${index + 1}_`;
    // Ensure extension is preserved after truncation
    const maxBaseLength = 95 - prefix.length; // keep room for .png (4 chars) and underscore/prefix
    const base = pathname.length > maxBaseLength ? pathname.substring(0, maxBaseLength) : pathname;
    // RETURN WITHOUT .png
    return `${prefix}${base}`;
  } catch {
    return `${index + 1}_invalid_url`;
  }
}


// Core: Capture screenshot with retry logic
async function captureScreenshot(page, url, filepath, retries = 0) {
  try {
    console.log(`📸 ${url}`);
    
    // Choose a waitUntil strategy based on retry number for robustness
    const waitStrategies = ['networkidle', 'load', 'domcontentloaded', 'commit'];
    const chosenWait = waitStrategies[Math.min(retries, waitStrategies.length - 1)];
    
    // Navigate with selected wait condition
    await page.goto(url, {
      waitUntil: chosenWait,
      timeout: CONFIG.timeout
    });
    
    // Wait for initial page load and stability
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(2000); // Initial stability wait

        // ✅ Spinner-safe wait logic
    try {
      console.log('  ⏳ Waiting for page spinner to disappear...');
      await page.waitForSelector('#spa-root', { timeout: 60000 });
      await page.waitForFunction(() => {
        const body = document.querySelector('body');
        return body && !body.classList.contains('loader');
      }, { timeout: 60000 });
      console.log('  ✅ Spinner removed and content wrapper visible');

      // ✅ Extra delay to allow lazy-loaded elements (images, carousels, etc.) to render
      await page.waitForTimeout(10000);
      console.log('  ⏱️ Extra 10s buffer after spinner removal');
    } catch (err) {
      console.warn('  ⚠️ Spinner or #spa-root not fully stable, proceeding anyway...');
    }
    // 1. Force load all lazy-loaded images
    await page.evaluate(() => {
      // Force load lazy images by removing the loading attribute
      document.querySelectorAll('img[loading="lazy"]').forEach(img => {
        img.loading = 'eager';
      });
      
      // For images using data-src or data-srcset
      document.querySelectorAll('img[data-src]').forEach(img => {
        img.src = img.dataset.src;
      });
      
      document.querySelectorAll('img[data-srcset]').forEach(img => {
        img.srcset = img.dataset.srcset;
      });
      
      // Trigger scroll events that might load images
      window.scrollBy(0, window.innerHeight);
      window.scrollTo(0, 0);
    });
    
    // 2. Wait for all images to load or timeout
    await Promise.all([
      // Wait for network to be idle
      page.waitForLoadState('networkidle'),
      
      // Wait for all images to either load or fail
      page.evaluate(async () => {
        const selectors = ['img', 'picture source[srcset]', 'picture source[src]'];
        const waitForImages = (timeout = 10000) => {
          return new Promise((resolve) => {
            const elements = Array.from(document.querySelectorAll(selectors.join(',')));
            let remaining = elements.length;
            
            if (!remaining) return resolve();
            
            const timer = setTimeout(resolve, timeout);
            
            function onLoad() {
              remaining--;
              if (remaining === 0) {
                clearTimeout(timer);
                resolve();
              }
            }
            
            elements.forEach(element => {
              if (element.complete) {
                return onLoad();
              }
              element.addEventListener('load', onLoad);
              element.addEventListener('error', onLoad);
            });
          });
        };
        
        await waitForImages();
      })
    ]);
    
    // 3. Fix navigation bar position by removing sticky behavior
    await page.evaluate(() => {
      // First, reset any problematic transforms or positions
      document.body.style.transform = 'none';
      document.documentElement.style.transform = 'none';
      
      // Add a style tag to override the sticky header
      const style = document.createElement('style');
      style.innerHTML = `
        .cmp-header--container .sticky,
        .cmp-header--container.sticky,
        [class*="header--container"] .sticky,
        [class*="header--container"].sticky {
          position: static !important;
          top: auto !important;
          bottom: auto !important;
          transform: none !important;
          -webkit-transform: none !important;
          z-index: auto !important;
        }
      `;
      document.head.appendChild(style);
      
      // Function to remove sticky/fixed positioning
      const removeSticky = (element) => {
        if (!element || !element.style) return;
        
        // Remove sticky/fixed positioning
        const style = window.getComputedStyle(element);
        if (['sticky', 'fixed'].includes(style.position)) {
          element.style.position = 'static';
          element.style.top = 'auto';
          element.style.bottom = 'auto';
        }
        // Remove any transform that might be affecting position
        element.style.transform = 'none';
        element.style.webkitTransform = 'none';
        
        // Remove any z-index that might be causing layering issues
        element.style.zIndex = 'auto';
      };
      
      // Try to find the navigation bar
      const findNavBar = () => {
        // Look for common navigation elements
        const selectors = [
          'header', 'nav', '.header', '.navbar', 
          '.navigation', '.nav', '[role="navigation"]',
          '#header-nav', '.sticky', '.fixed',
          '[class*="header"]', '[id*="header"]',
          '[class*="nav"]', '[id*="nav"]'
        ];
        
        // Get all potential navigation elements
        const possibleNavs = [];
        selectors.forEach(selector => {
          try {
            const elements = document.querySelectorAll(selector);
            elements.forEach(el => possibleNavs.push(el));
          } catch (e) {
            console.warn(`Invalid selector: ${selector}`, e);
          }
        });
        
        // Find the most likely navigation bar
        const likelyNavs = possibleNavs.filter(el => {
          if (!el || !el.getBoundingClientRect) return false;
          
          const rect = el.getBoundingClientRect();
          const style = window.getComputedStyle(el);
          const isVisible = style.display !== 'none' && 
                          style.visibility !== 'hidden' &&
                          rect.width > 0 && 
                          rect.height > 0;
          
          return isVisible && (
            // Either it's at the top of the page
            rect.top <= 200 ||
            // Or it has navigation-like classes/IDs
            /nav|header|menu|main/i.test(el.className + ' ' + el.id)
          );
        });
        
        // Return the most top-positioned navigation element
        return likelyNavs.sort((a, b) => 
          a.getBoundingClientRect().top - b.getBoundingClientRect().top
        )[0] || null;
      };
      
      // Find the navigation bar
      const navBar = findNavBar();
      if (navBar) {
        // Remove sticky/fixed positioning
        removeSticky(navBar);
        
        // Also check parent elements
        let parent = navBar.parentElement;
        for (let i = 0; i < 3 && parent; i++) { // Check up to 3 levels up
          removeSticky(parent);
          parent = parent.parentElement;
        }
        
        // Reset any transforms that might affect positioning
        navBar.style.transform = 'none';
        navBar.style.webkitTransform = 'none';
        
        // Ensure it's at the top of the viewport
        navBar.style.position = 'static';
        navBar.style.top = 'auto';
        navBar.style.zIndex = 'auto';
        
        // Reset body padding if it was added by the navigation
        document.body.style.paddingTop = '0';
        document.documentElement.style.scrollPaddingTop = '0';
      }
      
      // Remove any other sticky/fixed elements that might interfere
      document.querySelectorAll('*').forEach(el => {
        const style = window.getComputedStyle(el);
        if (['sticky', 'fixed'].includes(style.position) && 
            style.top !== 'auto' && 
            !el.contains(navBar)) {
          el.style.position = 'static';
          el.style.top = 'auto';
          el.style.bottom = 'auto';
        }
      });
    });
    
    // 4. Additional scroll to trigger any lazy-loaded content
    await autoScroll(page);
    
    // Helper function for smooth scrolling
    async function autoScroll(page) {
      await page.evaluate(async () => {
        await new Promise((resolve) => {
          let totalHeight = 0;
          const distance = 100;
          const timer = setInterval(() => {
            const scrollHeight = document.body.scrollHeight;
            window.scrollBy(0, distance);
            totalHeight += distance;
            
            if (totalHeight >= scrollHeight || totalHeight > 5000) {
              clearInterval(timer);
              resolve();
            }
          }, 100);
        });
      });
    }

    // 1. Try to accept cookies
    try {
      console.log('  🔍 Looking for cookie acceptance button...');
      await page.waitForSelector(CONFIG.cookieSettings.acceptButton, {
        state: 'visible',
        timeout: CONFIG.cookieSettings.maxWaitForButton
      });
      
      // Click the accept button using multiple methods for reliability
      await Promise.race([
        page.click(CONFIG.cookieSettings.acceptButton),
        page.evaluate(sel => {
          const btn = document.querySelector(sel);
          if (btn) {
            btn.click();
            return true;
          }
          return false;
        }, CONFIG.cookieSettings.acceptButton)
      ]);
      
      console.log('  ✅ Accepted cookies');
      await page.waitForTimeout(CONFIG.cookieSettings.waitAfterAccept);
    } catch (cookieError) {
      console.log('  ℹ️ No cookie acceptance button found or already accepted');
    }

    // 2. Remove any remaining elements
    for (const selector of CONFIG.removeSelectors) {
      try {
        await page.evaluate(sel => {
          document.querySelectorAll(sel).forEach(el => el.remove());
        }, selector);
      } catch (e) {
        // Ignore errors
      }
    }
    
    // Take full-page screenshot
    await page.screenshot({
      path: filepath,
      type: 'png',
      fullPage: true,
      timeout: 30000
    });
    
    console.log(`  ✅ Screenshot Captured: ${path.basename(filepath)}`);
    return true;
    
  } catch (error) {
    if (retries < CONFIG.maxRetries) {
      console.log(`  ⚠️  Retry ${retries + 1}/${CONFIG.maxRetries} for ${url}`);
      await page.waitForTimeout(2000); // Wait before retry
      return captureScreenshot(page, url, filepath, retries + 1);
    } else {
      console.error(`  ❌ Failed after ${CONFIG.maxRetries} retries: ${url}`);
      console.error(`     Error: ${error.message}`);
      // Final fallback: try to capture whatever is currently rendered
      try {
        await page.waitForLoadState('domcontentloaded', { timeout: 5000 }).catch(() => {});
        await page.waitForTimeout(1500);
        await page.screenshot({ path: filepath, type: 'png', fullPage: true, timeout: 15000 });
        console.log(`  ✅ Fallback screenshot saved: ${path.basename(filepath)}`);
        return true;
      } catch (fallbackError) {
        console.error(`  ❌ Fallback screenshot failed: ${fallbackError.message}`);
        return false;
      }
    }
  }
}

// Core: Process a single URL pair
async function processUrlPair(browser, prodUrl, stageUrl, index, deviceConfig) {
  const context = await browser.newContext({
    ...deviceConfig,
    acceptDownloads: false,
    javaScriptEnabled: true
  });

  try {
    // Generate filenames with Prod_ and Stage_ prefixes (ensure .png appended only once)
    const baseProd = generateFilename(prodUrl, index).replace(/\.png$/i, '');
    const baseStage = generateFilename(stageUrl, index).replace(/\.png$/i, '');

    const prodFilename = `prod_${baseProd}.png`;
    const stageFilename = `stage_${baseStage}.png`;

    const prodPath = path.join(CONFIG.screenshots.production, prodFilename);
    const stagePath = path.join(CONFIG.screenshots.stage, stageFilename);

    // ✅ Open fresh page for PROD
    const prodPage = await context.newPage();
    await captureScreenshot(prodPage, prodUrl, prodPath);
    await prodPage.close();

    // ✅ Open fresh page for STAGE
    const stagePage = await context.newPage();
    await captureScreenshot(stagePage, stageUrl, stagePath);
    await stagePage.close();

  } finally {
    await context.close();
  }
}

// Core: Process URLs in parallel batches
async function processUrlsInParallel(browser, prodUrls, stageUrls, deviceConfig) {
  const pairs = prodUrls
    .map((url, idx) => ({
      prod: { url, index: idx, type: 'prod' },
      stage: { url: stageUrls[idx], index: idx, type: 'stage' },
      index: idx
    }))
    .filter(pair => pair.stage.url); // Only include URLs that exist in both

  const total = pairs.length;
  
  console.log(`\n🚀 Processing ${total} URL pairs in parallel (${CONFIG.parallelBatches} concurrent pages)...\n`);
  
  // Process all URL pairs in parallel batches
  for (let i = 0; i < pairs.length; i += CONFIG.parallelBatches) {
    const batch = pairs.slice(i, i + CONFIG.parallelBatches);
    const batchNum = Math.floor(i / CONFIG.parallelBatches) + 1;
    const totalBatches = Math.ceil(pairs.length / CONFIG.parallelBatches);
    
    console.log(`\n📦 Processing batch ${batchNum}/${totalBatches} (URLs ${i + 1}-${Math.min(i + CONFIG.parallelBatches, total)})`);
    
    // Create a flat array of all URLs to process in parallel
    const allUrls = batch.flatMap(pair => [pair.prod, pair.stage]);
    
    // Process all URLs in parallel
    await Promise.all(
      allUrls.map(({ url, index, type }) => 
        (async () => {
          const context = await browser.newContext(deviceConfig);
          try {
            const page = await context.newPage();

            // Ensure filename base does NOT contain .png and add prod_/stage_ prefix
            const base = generateFilename(url, index).replace(/\.png$/i, '');
            const prefix = type === 'prod' ? 'prod_' : 'stage_';
            const filename = `${prefix}${base}.png`;

            const screenshotPath = type === 'prod' ? CONFIG.screenshots.production : CONFIG.screenshots.stage;
            const filepath = path.join(screenshotPath, filename);
            
            await captureScreenshot(page, url, filepath);
            await page.close();
          } finally {
            await context.close();
          }
        })()
      )
    );
  }
}

// Format timestamp to readable format
function formatTimestamp(timestamp) {
  return new Date(timestamp).toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true
  });
}

// Calculate duration in human-readable format
function formatDuration(ms) {
  const seconds = Math.floor((ms / 1000) % 60);
  const minutes = Math.floor((ms / (1000 * 60)) % 60);
  const hours = Math.floor((ms / (1000 * 60 * 60)) % 24);
  
  const parts = [];
  if (hours > 0) parts.push(`${hours} hour${hours > 1 ? 's' : ''}`);
  if (minutes > 0) parts.push(`${minutes} minute${minutes > 1 ? 's' : ''}`);
  if (seconds > 0 || parts.length === 0) parts.push(`${seconds} second${seconds !== 1 ? 's' : ''}`);
  
  return parts.join(', ');
}

async function main() {
  const startTime = Date.now();
  const startTimeFormatted = formatTimestamp(startTime);
  
  console.log('🎬 React SPA Screenshot Automation Tool\n');
  console.log('='.repeat(60));
  console.log(`⏱️  Process started at: ${startTimeFormatted}`);
  console.log('='.repeat(60), '\n');
  
  // Parse CLI args and env vars for non-interactive mode
  const argv = require('minimist')(process.argv.slice(2));
  const envBrowser = process.env.BROWSER && process.env.BROWSER.toLowerCase();
  const envDevice = process.env.DEVICE && process.env.DEVICE.toLowerCase();
  const dryRun = Boolean(argv['dry-run'] || argv.dryrun || process.env.DRY_RUN);
  const argBrowser = argv.browser && String(argv.browser).toLowerCase();
  const argDevice = argv.device && String(argv.device).toLowerCase();

  // User selections
  // console.log('\n📋 Configuration:');
  const browserInput = argBrowser || envBrowser || await prompt('select the browser: 1.Chrome, 2.Firefox, 3.safari: ');
  const deviceInput = argDevice || envDevice || await prompt('select the device: 1.desktop, 2.tablet, 3.mobile: ');
  const browserSel = normalizeBrowser(browserInput);
  const deviceSel = normalizeDevice(deviceInput);
  
  // Validate choices
  const browsers = { chromium, firefox, webkit };
  const browserName = browserSel.key;
  
  if (!browsers[browserName]) {
    console.error('❌ Invalid browser choice. Use: chromium, firefox, or webkit');
    process.exit(1);
  }
  
  if (!DEVICES[deviceSel.key]) {
    console.error('❌ Invalid device choice. Use: desktop, tablet, or mobile');
    process.exit(1);
  }
  
  const deviceConfig = {
    ...DEVICES[deviceSel.key],
    userAgent: USER_AGENTS[browserName][deviceSel.key]
  };

  console.log(`\n✅ Selected: ${browserName} browser, ${deviceSel.key} device`);
  console.log(`Browser selected: ${browserSel.label}`);
  console.log(`Device selected: ${deviceSel.label}`);
  console.log('='.repeat(50));
  if (dryRun) {
    console.log('🧪 Dry run enabled. Exiting before any browser launch or file operations.');
    return;
  }
  
  // Clean old screenshots
  await cleanScreenshots();
  
  // Create directories
  await createDirectories();
  
  // Load URLs
  console.log('\n📥 Loading URLs...');
  const { production, stage } = await loadUrls();
  console.log(`✅ Loaded ${production.length} production URLs and ${stage.length} stage URLs`);
  
  // Launch browser
  console.log(`\n🌐 Launching ${browserName} browser...`);
  const browser = await browsers[browserName].launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  });
  
  try {
    // Process all URLs
    await processUrlsInParallel(browser, production, stage, deviceConfig);
    
    // Summary
    const endTime = Date.now();
    const ms = endTime - startTime;
    
    const totalSeconds = Math.floor(ms / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    
    let duration;
    if (hours > 0) {
      duration = `${hours} hr ${minutes} min ${seconds} sec`;
    } else if (minutes > 0) {
      duration = `${minutes} min ${seconds} sec`;
    } else {
      duration = `${seconds} sec`;
    }
    
    console.log('\n' + '='.repeat(50));
    console.log('✨ Screenshot capture completed!');
    console.log(`⏱️  Total time: ${duration}`);
    console.log(`📊 Processed: ${production.length} URL pairs`);
    console.log(`📁 Screenshots saved in: ${CONFIG.screenshots.production} and ${CONFIG.screenshots.stage}`);
    console.log('='.repeat(50));
    
  } finally {
    await browser.close();
  }
}

// Execute
main().catch(error => {
  console.error('\n💥 Fatal error:', error);
  process.exit(1);
});
