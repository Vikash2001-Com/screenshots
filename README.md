# Website Screenshot Comparison Tool

Automated visual regression testing tool that captures and compares screenshots between Production and Stage environments. Built with Playwright and Pixelmatch for accurate visual diffing.

## ✨ Features

- 🔄 Automated screenshot capture for Production and Stage URLs
- 🖥️ Multiple device support (desktop, tablet, mobile)
- 🔍 Smart visual comparison with configurable thresholds
- 📊 Detailed HTML report with side-by-side comparison
- 🎨 Customizable diff highlighting
- ⚡ Fast parallel processing
- 🛠️ Configurable sensitivity and thresholds
- 📦 Self-contained with minimal dependencies

## 📋 Prerequisites

- Node.js 16 or higher
- npm 7 or higher
- Playwright browsers (installed automatically)

## 🚀 Installation

1. Clone the repository:
   ```bash
   git clone <repository-url>
   cd screenshots
   ```

2. Install dependencies:
   ```bash
   npm install
   ```

3. Install Playwright browsers:
   ```bash
   npx playwright install
   ```

## 🖼️ Capturing Screenshots

### Interactive Mode

Run the interactive script to capture screenshots:

```bash
node screenshots.js
```

You'll be prompted to select:
- Browser (Chrome, Firefox, Safari)
- Device type (Desktop, Tablet, Mobile)

### Non-Interactive Mode

For CI/CD pipelines or automated testing:

```bash
node screenshots.js --browser=chromium --device=desktop
```

### Available Options

| Option      | Description                     | Default   |
|-------------|---------------------------------|-----------|
| `--browser` | Browser to use (chromium, firefox, webkit) | chromium  |
| `--device`  | Device type (desktop, tablet, mobile) | desktop   |
| `--dry-run` | Parse arguments and exit         | false     |

## 🔍 Comparing Screenshots

After capturing screenshots, run the comparison:

```bash
node image-comparer.js
```

This will:
1. Compare all matching screenshot pairs
2. Generate diff images for visual differences
3. Create an HTML report with results
4. Open the report in your default browser

### Comparison Configuration

Edit the `CONFIG` object in `image-comparer.js` to adjust:

```javascript
const CONFIG = {
  folders: {
    production: './screenshots/production',
    stage: './screenshots/stage',
    diff: './screenshots/diff',
    report: './screenshots/report'
  },
  threshold: 0.2,          // Pixel matching threshold (0.0 to 1.0)
  diffColor: { r: 255, g: 0, b: 255 }, // Pink color for differences
  passThreshold: 0.5      // % of different pixels to consider as PASS
};
```

## 📊 Understanding the Report

The HTML report includes:

- Summary statistics (pass/fail counts, average difference)
- Side-by-side comparison of screenshots
- Visual diff highlighting
- Filtering options (show all/passed/failed)
- Detailed difference metrics

## 🔧 Troubleshooting

### Common Issues

1. **Screenshots not matching exactly**
   - Adjust the `threshold` in `image-comparer.js`
   - Ensure viewport sizes match between captures
   - Check for dynamic content (ads, timestamps, etc.)

2. **Browser launch issues**
   - Run `npx playwright install`
   - Check browser installation paths

3. **Missing dependencies**
   - Run `npm install` to ensure all packages are installed

## 🛠️ Advanced Usage

### Custom URL Lists

Edit these files to specify which URLs to capture:
- `Production_urls.json` - Production environment URLs
- `Stage_urls.json` - Stage environment URLs

Both files should contain matching URL arrays in the same order.

### Custom Device Profiles

Edit the `DEVICES` constant in `screenshots.js` to add or modify device profiles:

```javascript
const DEVICES = {
  desktop: { width: 1920, height: 1080, isMobile: false },
  tablet: { width: 768, height: 1024, isMobile: true },
  mobile: { width: 375, height: 667, isMobile: true }
};
```

### Crawling Site URLs

Use `crawl-urls.js` to discover every internal link starting from a given page:

```bash
node crawl-urls.js --start=https://www.example.com --output=urls.json
```

- `--start` (required) sets the root page to crawl. Duplicate links are filtered and `.pdf` files are skipped automatically.
- `--output` (optional) writes the discovered URLs—preserving the navigation order—to a JSON file; omit to print to stdout.
- `--verbose` logs each visited page.
- `--headful` opens a visible browser window (defaults to headless).
- `--timeout=<ms>` overrides the navigation timeout (default `30000` ms).

The crawler uses Playwright to load each page, collects internal `<a>` links, and recursively visits them until no new links remain. URLs keep the first-seen navigation order, and the script prints the total count at the end.

## 📝 License

This project is licensed under the MIT License.

## 🤝 Contributing

Contributions are welcome! Please open an issue or submit a pull request.

## License

ISC