const fs = require('fs').promises;
const path = require('path');
const { v4: uuidv4 } = require('uuid');

// Configuration
const CONFIG = {
  reportsDir: './screenshots/reports',
  archiveDir: './screenshots/archive',
  maxReportsToKeep: 10, // Maximum number of reports to keep in the active reports directory
  metadataFile: 'metadata.json'
};

/**
 * Ensures the necessary directories exist
 */
async function ensureDirectories() {
  await fs.mkdir(CONFIG.reportsDir, { recursive: true });
  await fs.mkdir(CONFIG.archiveDir, { recursive: true });
}

/**
 * Saves HTML report with versioning
 * @param {string} htmlContent - The HTML content to save
 * @param {Object} metadata - Additional metadata to store with the report
 * @returns {Promise<Object>} - Information about the saved report
 */
async function saveHtmlReport(htmlContent, metadata = {}) {
  try {
    await ensureDirectories();
    
    // Generate a unique ID and timestamp for the report
    const reportId = uuidv4();
    const timestamp = new Date().toISOString();
    const reportDir = path.join(CONFIG.reportsDir, reportId);
    const assetsDir = path.join(reportDir, 'assets');
    
    // Create directories for this report
    await fs.mkdir(reportDir, { recursive: true });
    await fs.mkdir(assetsDir, { recursive: true });
    
    // Process HTML content to update asset paths
    const processedHtml = htmlContent.replace(
      /(src|href)="([^"]+)"/g, 
      (match, attr, url) => {
        // Skip data URLs and absolute URLs
        if (url.startsWith('data:') || url.startsWith('http') || url.startsWith('//')) {
          return match;
        }
        
        // Get the base filename
        const filename = path.basename(url);
        // Create a new path in the assets directory
        const newPath = `./assets/${filename}`;
        
        // Copy the file to the assets directory if it exists
        const sourcePath = path.join(path.dirname(metadata.sourceFile || ''), url);
        fs.copyFile(sourcePath, path.join(assetsDir, filename)).catch(console.error);
        
        return `${attr}="${newPath}"`;
      }
    );
    
    // Save the HTML content
    const htmlPath = path.join(reportDir, 'index.html');
    await fs.writeFile(htmlPath, processedHtml, 'utf-8');
    
    // Save metadata
    const metadataPath = path.join(reportDir, CONFIG.metadataFile);
    const reportMetadata = {
      id: reportId,
      timestamp,
      ...metadata,
      htmlPath: path.relative(process.cwd(), htmlPath)
    };
    
    await fs.writeFile(metadataPath, JSON.stringify(reportMetadata, null, 2), 'utf-8');
    
    // Clean up old reports if needed
    await cleanupOldReports();
    
    return {
      success: true,
      reportId,
      timestamp,
      path: reportDir,
      htmlPath
    };
  } catch (error) {
    console.error('Error saving HTML report:', error);
    throw error;
  }
}

/**
 * Archives old reports to prevent the reports directory from growing too large
 */
async function cleanupOldReports() {
  try {
    const reportDirs = await fs.readdir(CONFIG.reportsDir);
    
    if (reportDirs.length <= CONFIG.maxReportsToKeep) {
      return; // No need to clean up
    }
    
    // Get stats for all report directories to sort by creation time
    const reportStats = await Promise.all(
      reportDirs.map(async dir => {
        const stat = await fs.stat(path.join(CONFIG.reportsDir, dir));
        return { dir, mtime: stat.mtimeMs };
      })
    );
    
    // Sort by oldest first
    reportStats.sort((a, b) => a.mtime - b.mtime);
    
    // Determine which reports to archive (oldest ones beyond the limit)
    const reportsToArchive = reportStats.slice(0, reportDirs.length - CONFIG.maxReportsToKeep);
    
    // Move old reports to archive
    for (const { dir } of reportsToArchive) {
      const source = path.join(CONFIG.reportsDir, dir);
      const target = path.join(CONFIG.archiveDir, dir);
      
      try {
        await fs.rename(source, target);
        console.log(`Archived old report: ${dir}`);
      } catch (error) {
        console.error(`Failed to archive report ${dir}:`, error);
      }
    }
  } catch (error) {
    console.error('Error cleaning up old reports:', error);
  }
}

/**
 * Retrieves a list of all saved reports
 * @returns {Promise<Array>} - Array of report metadata objects
 */
async function listReports() {
  try {
    const reportDirs = await fs.readdir(CONFIG.reportsDir);
    const reports = [];
    
    for (const dir of reportDirs) {
      try {
        const metadataPath = path.join(CONFIG.reportsDir, dir, CONFIG.metadataFile);
        const metadata = JSON.parse(await fs.readFile(metadataPath, 'utf-8'));
        reports.push(metadata);
      } catch (error) {
        console.warn(`Skipping invalid report directory: ${dir}`, error);
      }
    }
    
    // Sort by timestamp, newest first
    return reports.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
  } catch (error) {
    console.error('Error listing reports:', error);
    return [];
  }
}

/**
 * Gets a specific report by ID
 * @param {string} reportId - The ID of the report to retrieve
 * @returns {Promise<Object|null>} - The report data and metadata, or null if not found
 */
async function getReport(reportId) {
  try {
    const reportDir = path.join(CONFIG.reportsDir, reportId);
    const metadataPath = path.join(reportDir, CONFIG.metadataFile);
    const htmlPath = path.join(reportDir, 'report.html');
    
    // Check if the report exists
    try {
      await fs.access(metadataPath);
      await fs.access(htmlPath);
    } catch {
      return null; // Report not found
    }
    
    const metadata = JSON.parse(await fs.readFile(metadataPath, 'utf-8'));
    const htmlContent = await fs.readFile(htmlPath, 'utf-8');
    
    return {
      ...metadata,
      htmlContent
    };
  } catch (error) {
    console.error(`Error retrieving report ${reportId}:`, error);
  }
}

// Main function to handle CLI commands
async function main() {
  const args = process.argv.slice(2);
  
  // If no command is provided, try to save with default values
  if (args.length === 0) {
    const defaultReportPath = path.join('screenshots', 'report', 'comparison-report.html');
    const defaultTitle = 'Screenshot Comparison Report';
    
    try {
      const content = await fs.readFile(defaultReportPath, 'utf8');
      const result = await saveHtmlReport(content, {
        title: defaultTitle,
        sourceFile: defaultReportPath,
        savedAt: new Date().toISOString()
      });
      
      console.log('✅ Report saved successfully!');
      console.log(`   ID: ${result.reportId}`);
      console.log(`   Path: ${result.path}`);
      console.log(`   Open in browser: file://${path.resolve(result.htmlPath)}`);
      return;
    } catch (error) {
      console.error('❌ Failed to save report:', error.message);
      showHelp();
      process.exit(1);
    }
  }
  
  const command = args[0];
  
  switch (command) {
    case 'save': {
      const title = args[1] || 'Untitled Report';
      const filePath = args[2];
      
      if (!filePath) {
        console.error('Please provide a file path. Usage: node save.js save "Report Title" path/to/report.html');
        process.exit(1);
      }
      
      try {
        const content = await fs.readFile(filePath, 'utf8');
        const result = await saveHtmlReport(content, {
          title,
          sourceFile: filePath,
          savedAt: new Date().toISOString()
        });
        
        console.log('✅ Report saved successfully!');
        console.log(`   ID: ${result.reportId}`);
        console.log(`   Path: ${result.path}`);
        console.log(`   Open in browser: file://${path.resolve(result.htmlPath)}`);
      } catch (error) {
        console.error('❌ Failed to save report:', error.message);
        process.exit(1);
      }
      break;
    }
      
    case 'get': {
      const reportId = args[1];
      if (!reportId) {
        console.error('Please provide a report ID. Usage: node save.js get <report-id>');
        process.exit(1);
      }
      const report = await getReport(reportId);
      if (!report) {
        console.error(`Report with ID ${reportId} not found.`);
        process.exit(1);
      }
      console.log(`\nReport: ${report.title || 'Untitled Report'}`);
      console.log('--------------------------------');
      console.log(`ID: ${report.id}`);
      console.log(`Date: ${new Date(report.timestamp).toLocaleString()}`);
      console.log(`HTML Path: ${report.htmlPath}`);
      console.log('--------------------------------');
      console.log('\nOpen the HTML file in your browser to view the report.');
      break;
    }
      
    case 'list': {
      const reports = await listReports();
      if (reports.length === 0) {
        console.log('No saved reports found.');
        break;
      }
      console.log('\nSaved Reports:');
      console.log('--------------');
      reports.forEach((report, index) => {
        console.log(`[${index + 1}] ${report.title || 'Untitled Report'}`);
        console.log(`    ID: ${report.id}`);
        console.log(`    Date: ${new Date(report.timestamp).toLocaleString()}`);
        console.log(`    Path: ${report.htmlPath}`);
        console.log('--------------');
      });
      break;
    }
    
    default:
      // If first argument is a file path, treat it as a save command with default title
      if (fs.existsSync(args[0]) || fs.existsSync(path.join(process.cwd(), args[0]))) {
        const filePath = args[0];
        const title = args[1] || `Report ${new Date().toLocaleString()}`;
        
        try {
          const content = await fs.readFile(filePath, 'utf8');
          const result = await saveHtmlReport(content, {
            title,
            sourceFile: filePath,
            savedAt: new Date().toISOString()
          });
          
          console.log('✅ Report saved successfully!');
          console.log(`   ID: ${result.reportId}`);
          console.log(`   Path: ${result.path}`);
          console.log(`   Open in browser: file://${path.resolve(result.htmlPath)}`);
        } catch (error) {
          console.error('❌ Failed to save report:', error.message);
          process.exit(1);
        }
      } else {
        showHelp();
        process.exit(1);
      }
  }
}

// Helper function to show help message
function showHelp() {
  console.log('\nUsage:');
  console.log('  node save.js <file-path> [title]  - Save a new report with optional title');
  console.log('  node save.js save <title> <file>  - Save a new report with title');
  console.log('  node save.js list                 - List all saved reports');
  console.log('  node save.js get <report-id>      - View a specific report');
  console.log('\nExamples:');
  console.log('  node save.js screenshots/report/comparison-report.html "My Report"');
  console.log('  node save.js save "Homepage Test" results/homepage.html');
  console.log('  node save.js list');
  console.log('  node save.js get 550e8400-e29b-41d4-a716-446655440000');
  console.log('  node save.js  # Saves the default report (screenshots/report/comparison-report.html)');
}

// Only run if this file is being executed directly
if (require.main === module) {
  main().catch(error => {
    console.error('Error:', error);
    process.exit(1);
  });
}

module.exports = {
  saveHtmlReport,
  listReports,
  getReport,
  cleanupOldReports,
  CONFIG
};
