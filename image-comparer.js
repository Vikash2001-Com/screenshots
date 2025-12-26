const fs = require('fs').promises;
const path = require('path');
const { PNG } = require('pngjs');
const pixelmatch = require('pixelmatch');
const open = require('open');

// Configuration
const CONFIG = {
  folders: {
    production: './screenshots/production',
    stage: './screenshots/stage',
    diff: './screenshots/diff',
    report: './screenshots/report'
  },
  threshold: 0.2, // Sensitivity: 0.0 (strict) to 1.0 (lenient)
  diffColor: { r: 255, g: 0, b: 255 }, // Magenta for differences
  passThreshold: 0.5 // % of different pixels to consider as PASS (0.5% default)
};

// Utility: Read PNG file
async function readPNG(filepath) {
  const buffer = await fs.readFile(filepath);
  return PNG.sync.read(buffer);
}

// Utility: Write PNG file
async function writePNG(filepath, png) {
  const buffer = PNG.sync.write(png);
  await fs.writeFile(filepath, buffer);
}

// Utility: Resize image to match dimensions
function resizeImage(img, width, height) {
  const resized = new PNG({ width, height });
  
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const srcX = Math.floor(x * img.width / width);
      const srcY = Math.floor(y * img.height / height);
      const srcIdx = (img.width * srcY + srcX) << 2;
      const dstIdx = (width * y + x) << 2;
      
      resized.data[dstIdx] = img.data[srcIdx];
      resized.data[dstIdx + 1] = img.data[srcIdx + 1];
      resized.data[dstIdx + 2] = img.data[srcIdx + 2];
      resized.data[dstIdx + 3] = img.data[srcIdx + 3];
    }
  }
  
  return resized;
}

// Core: Compare two screenshots
async function compareScreenshots(prodPath, stagePath, filename) {
  try {
    console.log(`  🔍 Comparing: ${filename}`);
    
    // Read both images
    const img1 = await readPNG(prodPath);
    const img2 = await readPNG(stagePath);
    
    // Handle dimension mismatch
    let imgProduction = img1;
    let imgStage = img2;
    let width = img1.width;
    let height = img1.height;
    
    if (img1.width !== img2.width || img1.height !== img2.height) {
    //   console.log(`  ⚠️  Dimension mismatch - Prod: ${img1.width}x${img1.height}, Stage: ${img2.width}x${img2.height}`);
      
      // Use the larger dimensions
      width = Math.max(img1.width, img2.width);
      height = Math.max(img1.height, img2.height);
      
      if (img1.width !== width || img1.height !== height) {
        imgProduction = resizeImage(img1, width, height);
      }
      if (img2.width !== width || img2.height !== height) {
        imgStage = resizeImage(img2, width, height);
      }
      
      console.log(`  ↔️  Resized to: ${width}x${height}`);
    }
    
    // Create diff image
    const diff = new PNG({ width, height });
    
    // Compare images
    const numDiffPixels = pixelmatch(
      imgProduction.data,
      imgStage.data,
      diff.data,
      width,
      height,
      {
        threshold: CONFIG.threshold,
        diffColor: [CONFIG.diffColor.r, CONFIG.diffColor.g, CONFIG.diffColor.b],
        diffColorAlt: [200, 200, 200] // Gray for anti-aliasing differences
      }
    );
    
    // Calculate difference percentage
    const totalPixels = width * height;
    const diffPercentage = (numDiffPixels / totalPixels * 100).toFixed(2);
    const isPassed = parseFloat(diffPercentage) <= CONFIG.passThreshold;
    
    // Save diff image only if failed
    let diffImagePath = null;
    if (!isPassed) {
      diffImagePath = path.join(CONFIG.folders.diff, filename);
      await writePNG(diffImagePath, diff);
      console.log(`  ❌ FAILED - ${diffPercentage}% different (${numDiffPixels.toLocaleString()} pixels)`);
    } else {
      console.log(`  ✅ PASSED - ${diffPercentage}% different`);
    }
    
    return {
      filename,
      passed: isPassed,
      diffPixels: numDiffPixels,
      totalPixels,
      diffPercentage: parseFloat(diffPercentage),
      dimensions: { width, height },
      diffImagePath: diffImagePath ? path.relative(CONFIG.folders.report, diffImagePath) : null,
      prodImagePath: path.relative(CONFIG.folders.report, prodPath),
      stageImagePath: path.relative(CONFIG.folders.report, stagePath)
    };
    
  } catch (error) {
    console.error(`  ❌ ERROR comparing ${filename}: ${error.message}`);
    return {
      filename,
      passed: false,
      error: error.message,
      diffPercentage: null
    };
  }
}

// Core: Get matching screenshot pairs
async function getScreenshotPairs() {
  const prodFiles = await fs.readdir(CONFIG.folders.production);
  const stageFiles = await fs.readdir(CONFIG.folders.stage);
  
  // Filter and sort files numerically
  const getNumericValue = (str) => {
    const match = str.match(/(\d+)/);
    return match ? parseInt(match[1], 10) : 0;
  };
  
  // Create a map of base filenames (without prefix) to their full paths
  const prodMap = new Map();
  const stageMap = new Map();
  
  // Process production files
  prodFiles
    .filter(f => f.endsWith('.png'))
    .forEach(f => {
      // Remove 'prod_' or 'Prod_' prefix for matching
      let baseName = f;
      if (f.toLowerCase().startsWith('prod_')) {
        baseName = f.substring(5);
      } else if (f.startsWith('Prod_')) {
        baseName = f.substring(5);
      }
      prodMap.set(baseName, path.join(CONFIG.folders.production, f));
    });
  
  // Process stage files
  stageFiles
    .filter(f => f.endsWith('.png'))
    .forEach(f => {
      // Remove 'stage_' or 'Stage_' prefix for matching
      let baseName = f;
      if (f.toLowerCase().startsWith('stage_')) {
        baseName = f.substring(6);
      } else if (f.startsWith('Stage_')) {
        baseName = f.substring(6);
      }
      stageMap.set(baseName, path.join(CONFIG.folders.stage, f));
    });
  
  const pairs = [];
  
  // Find matching pairs by base filename
  for (const [baseName, prodPath] of prodMap.entries()) {
    if (stageMap.has(baseName)) {
      pairs.push({
        file: baseName,
        prodPath,
        stagePath: stageMap.get(baseName),
        sortValue: getNumericValue(baseName)
      });
    } else {
      console.warn(`⚠️  No matching stage screenshot for production file: ${baseName}`);
    }
  }
  
  // Sort pairs by numeric value in filename
  return pairs.sort((a, b) => a.sortValue - b.sortValue);
  
}

// Core: Generate HTML Report
async function generateHTMLReport(results) {
  const passed = results.filter(r => r.passed && !r.error).length;
  const failed = results.filter(r => !r.passed || r.error).length;
  const total = results.length;
  const passRate = ((passed / total) * 100).toFixed(1);
  
  const timestamp = new Date().toLocaleString();
  
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Screenshot Comparison Report</title>
    <style>
        * {
            margin: 0;
            padding: 0;
            box-sizing: border-box;
        }
        
        body {
            font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            padding: 20px;
            min-height: 100vh;
        }
        
        .container {
            max-width: 1400px;
            margin: 0 auto;
            background: white;
            border-radius: 12px;
            box-shadow: 0 20px 60px rgba(0,0,0,0.3);
            overflow: hidden;
        }
        
        .header {
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            color: white;
            padding: 40px;
            text-align: center;
        }
        
        .header h1 {
            font-size: 2.5em;
            margin-bottom: 10px;
        }
        
        .header p {
            font-size: 1.1em;
            opacity: 0.9;
        }
        
        .summary {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
            gap: 20px;
            padding: 40px;
            background: #f8f9fa;
        }
        
        .summary-card {
            background: white;
            padding: 25px;
            border-radius: 8px;
            box-shadow: 0 2px 8px rgba(0,0,0,0.1);
            text-align: center;
        }
        
        .summary-card h3 {
            color: #666;
            font-size: 0.9em;
            text-transform: uppercase;
            letter-spacing: 1px;
            margin-bottom: 10px;
        }
        
        .summary-card .value {
            font-size: 2.5em;
            font-weight: bold;
            margin-bottom: 5px;
        }
        
        .summary-card.total .value { color: #667eea; }
        .summary-card.passed .value { color: #10b981; }
        .summary-card.failed .value { color: #ef4444; }
        .summary-card.rate .value { color: #f59e0b; }
        
        .filters {
            padding: 20px 40px;
            background: white;
            border-bottom: 2px solid #f0f0f0;
            display: flex;
            gap: 15px;
            align-items: center;
        }
        
        .filter-btn {
            padding: 10px 20px;
            border: 2px solid #667eea;
            background: white;
            color: #667eea;
            border-radius: 6px;
            cursor: pointer;
            font-size: 0.95em;
            font-weight: 600;
            transition: all 0.3s;
        }
        
        .filter-btn:hover, .filter-btn.active {
            background: #667eea;
            color: white;
        }
        
        .results {
            padding: 40px;
        }
        
        .result-item {
            background: white;
            border: 2px solid #e5e7eb;
            border-radius: 8px;
            padding: 25px;
            margin-bottom: 25px;
            transition: all 0.3s;
        }
        
        .result-item:hover {
            box-shadow: 0 4px 12px rgba(0,0,0,0.1);
            transform: translateY(-2px);
        }
        
        .result-item.passed {
            border-left: 5px solid #10b981;
        }
        
        .result-item.failed {
            border-left: 5px solid #ef4444;
        }
        
        .result-header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-bottom: 20px;
            padding-bottom: 15px;
            border-bottom: 2px solid #f0f0f0;
        }
        
        .result-title {
            font-size: 1.3em;
            font-weight: 600;
            color: #1f2937;
        }
        
        .result-badge {
            padding: 8px 16px;
            border-radius: 20px;
            font-weight: 600;
            font-size: 0.9em;
        }
        
        .result-badge.passed {
            background: #d1fae5;
            color: #065f46;
        }
        
        .result-badge.failed {
            background: #fee2e2;
            color: #991b1b;
        }
        
        .result-stats {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
            gap: 15px;
            margin-bottom: 20px;
        }
        
        .stat-item {
            background: #f9fafb;
            padding: 12px;
            border-radius: 6px;
        }
        
        .stat-label {
            font-size: 0.85em;
            color: #6b7280;
            margin-bottom: 5px;
        }
        
        .stat-value {
            font-size: 1.1em;
            font-weight: 600;
            color: #1f2937;
        }
        
        .images-container {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
            gap: 20px;
            margin-top: 20px;
        }
        
        .image-box {
            border: 2px solid #e5e7eb;
            border-radius: 8px;
            overflow: hidden;
            background: #f9fafb;
        }
        
        .image-label {
            background: #667eea;
            color: white;
            padding: 10px;
            font-weight: 600;
            text-align: center;
        }
        
        .image-box.diff .image-label {
            background: #ef4444;
        }
        
        .image-box img {
            width: 100%;
            display: block;
            max-height: 400px;
            object-fit: contain;
            background: white;
        }
        
        .error-message {
            background: #fee2e2;
            color: #991b1b;
            padding: 15px;
            border-radius: 6px;
            margin-top: 10px;
        }
        
        .footer {
            background: #f8f9fa;
            padding: 20px;
            text-align: center;
            color: #666;
            font-size: 0.9em;
        }
    </style>
</head>
<body>
    <div class="container">
        <div class="header">
            <h1>📊 Screenshot Comparison Report</h1>
            <p>Generated on ${timestamp}</p>
        </div>
        
        <div class="summary">
            <div class="summary-card total">
                <h3>Total Tests</h3>
                <div class="value">${total}</div>
            </div>
            <div class="summary-card passed">
                <h3>Passed</h3>
                <div class="value">${passed}</div>
            </div>
            <div class="summary-card failed">
                <h3>Failed</h3>
                <div class="value">${failed}</div>
            </div>
            <div class="summary-card rate">
                <h3>Pass Rate</h3>
                <div class="value">${passRate}%</div>
            </div>
        </div>
        
        <div class="filters">
            <strong>Filter:</strong>
            <button class="filter-btn active" onclick="filterResults('all')">All (${total})</button>
            <button class="filter-btn" onclick="filterResults('passed')">Passed (${passed})</button>
            <button class="filter-btn" onclick="filterResults('failed')">Failed (${failed})</button>
        </div>
        
        <div class="results">
            ${results.map(result => `
                <div class="result-item ${result.passed ? 'passed' : 'failed'}" data-status="${result.passed ? 'passed' : 'failed'}">
                    <div class="result-header">
                        <div class="result-title">📄 ${result.filename}</div>
                        <span class="result-badge ${result.passed ? 'passed' : 'failed'}">
                            ${result.passed ? '✓ PASSED' : '✗ FAILED'}
                        </span>
                    </div>
                    
                    ${result.error ? `
                        <div class="error-message">
                            <strong>Error:</strong> ${result.error}
                        </div>
                    ` : `

                        
                        <div class="images-container">
                            <div class="image-box">
                                <div class="image-label">🟢 Production</div>
                                <img src="${result.prodImagePath}" alt="Production">
                            </div>
                            <div class="image-box">
                                <div class="image-label">🔵 Stage</div>
                                <img src="${result.stageImagePath}" alt="Stage">
                            </div>
                            ${result.diffImagePath ? `
                                <div class="image-box diff">
                                    <div class="image-label">🔴 Differences</div>
                                    <img src="${result.diffImagePath}" alt="Diff">
                                </div>
                            ` : ''}
                        </div>
                    `}
                </div>
            `).join('')}
        </div>
        
        <div class="footer">
            Generated by Pixelmatch Screenshot Comparison Tool
        </div>
    </div>
    
    <script>
        function filterResults(status) {
            const items = document.querySelectorAll('.result-item');
            const buttons = document.querySelectorAll('.filter-btn');
            
            buttons.forEach(btn => btn.classList.remove('active'));
            event.target.classList.add('active');
            
            items.forEach(item => {
                if (status === 'all') {
                    item.style.display = 'block';
                } else {
                    item.style.display = item.dataset.status === status ? 'block' : 'none';
                }
            });
        }
    </script>
</body>
</html>`;
  
  const reportPath = path.join(CONFIG.folders.report, 'comparison-report.html');
  await fs.writeFile(reportPath, html);
  console.log(`\n📄 HTML Report generated: ${reportPath}`);
  
  return reportPath;
}

// Main execution
async function main() {
  const startTime = Date.now();
  
  console.log('🎨 Pixelmatch Screenshot Comparison Tool\n');
  console.log('='.repeat(60));
  
  // Create necessary folders
  console.log('\n📁 Setting up folders...');
  await fs.mkdir(CONFIG.folders.diff, { recursive: true });
  await fs.mkdir(CONFIG.folders.report, { recursive: true });
  
  // Clean old diff images
  try {
    const oldDiffs = await fs.readdir(CONFIG.folders.diff);
    for (const file of oldDiffs) {
      if (file.endsWith('.png')) {
        await fs.unlink(path.join(CONFIG.folders.diff, file));
      }
    }
    console.log('✅ Cleaned old diff images');
  } catch (error) {
    console.log('⚠️  No old diff images to clean');
  }
  
  // Get screenshot pairs
  console.log('\n🔍 Finding screenshot pairs...');
  const pairs = await getScreenshotPairs();
  console.log(`✅ Found ${pairs.length} screenshot pairs to compare`);
  
  if (pairs.length === 0) {
    console.error('❌ No screenshot pairs found. Please run the screenshot script first.');
    process.exit(1);
  }
  
  // Compare screenshots
  console.log('\n🔄 Comparing screenshots...\n');
  const results = [];
  
  for (const pair of pairs) {
    const result = await compareScreenshots(pair.prodPath, pair.stagePath, pair.file);
    results.push(result);
  }
  
  // Generate report
  console.log('\n📊 Generating HTML report...');
  const reportPath = await generateHTMLReport(results);
  
  // Summary
  const endTime = Date.now();
  const duration = ((endTime - startTime) / 1000).toFixed(2);
  
  const passed = results.filter(r => r.passed && !r.error).length;
  const failed = results.filter(r => !r.passed || r.error).length;
  const passRate = ((passed / results.length) * 100).toFixed(1);
  
  console.log('\n' + '='.repeat(60));
  console.log('✨ Comparison completed!');
  console.log(`⏱️  Total time: ${duration} seconds`);
  console.log(`📊 Results: ${passed} passed, ${failed} failed (${passRate}% pass rate)`);
  console.log(`📁 Diff images saved: ${CONFIG.folders.diff} (${failed} images)`);
  console.log('📄 Report:', reportPath);
  console.log('='.repeat(60));
  
  // Open the report in the default browser with enhanced error handling
  try {
    // console.log('🌐 Attempting to open report in default browser...');
    
    // Convert to file URL format that works across platforms
    const fileUrl = `file://${path.resolve(reportPath).replace(/\\/g, '/')}`;
    
    // Try opening with the 'open' package first
    try {
      const open = require('open');
      await open(reportPath, { 
        wait: false,
        newInstance: true,
        app: { name: open.apps.chrome } // Try Chrome first, then fallback to default
      });
      console.log('✅ Report opened in browser');
    } catch (openError) {
    //   console.warn('⚠️  Could not open report with default browser, trying alternative method...');
      
      // Fallback to using start command on Windows
      if (process.platform === 'win32') {
        const { exec } = require('child_process');
        exec(`start "" "${fileUrl}"`, (error) => {
          if (error) throw error;
        });
      } else {
        // For non-Windows, try xdg-open (Linux) or open (macOS)
        const openCommand = process.platform === 'darwin' ? 'open' : 'xdg-open';
        const { exec } = require('child_process');
        exec(`${openCommand} "${fileUrl}"`, (error) => {
          if (error) throw error;
        });
      }
    }
    
    console.log('\n📄 Report generated at:');
    console.log(`   ${fileUrl}`);
    // console.log('\nIf the report did not open automatically, you can copy and paste the above URL into your browser.');
    
  } catch (error) {
    console.error('\n⚠️  Could not open report automatically:', error.message);
    console.log('\nPlease open the report manually from:');
    console.log(`   ${path.resolve(reportPath)}`);
    console.log('\nOr by opening this URL in your browser:');
    console.log(`   file://${path.resolve(reportPath).replace(/\\/g, '/')}`);
  }
}

// Execute
main().catch(error => {
  console.error('\n💥 Fatal error:', error);
  process.exit(1);
});