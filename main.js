const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
const path = require('path');
const fs = require('fs');

// SDK de licencias y actualizaciones (license.naira-studio.com/SDK/electron/)
const { LicenseManager, verifyTokenOffline } = require(path.join(__dirname, 'naira-license-sdk', 'license-manager.js'));
const { UpdateManager } = require(path.join(__dirname, 'naira-license-sdk', 'update-manager.js'));

const { spawn } = require('child_process');
const { promisify } = require('util');

let mainWindow;
const APP_NAME = 'SUYOKA Media Converter';
const APP_VERSION = '1.0.0';

const APP_SLUG = 'suyoka-media-converter';
const NAIRA_LICENSE_PUBLIC_KEY = process.env.NAIRA_LICENSE_PUBLIC_KEY || 'p_4KMgnq4SmrbU5K_zO6I3YJ5Q4yTIUV6evG9wWX590';
const NAIRA_LICENSE_URL = process.env.NAIRA_LICENSE_URL || 'http://127.0.0.1:8057';

const licenseManager = new LicenseManager({
  product: APP_SLUG,
  serviceUrl: NAIRA_LICENSE_URL,
  appVersion: '1.0.0',
  publicKey: NAIRA_LICENSE_PUBLIC_KEY,
});

const updateManager = new UpdateManager({
  product: APP_SLUG,
  currentVersion: '1.0.0',
  mode: 'notify',
  serviceUrl: NAIRA_LICENSE_URL,
  getLicenseToken: () => licenseManager.getToken(),
  locale: 'es',
});


// FFmpeg binary path resolution
let ffmpegPath = null;
let ffprobePath = null;
let hwAccelInfo = null;

function createWindow() {
  Menu.setApplicationMenu(null);

  console.log('Creating window...');
  console.log('__dirname:', __dirname);
  console.log('process.resourcesPath:', process.resourcesPath);
  
  const iconPath = path.join(__dirname, 'assets', 'icons', 'icon.ico');
  console.log('Icon path:', iconPath, 'exists:', fs.existsSync(iconPath));
  
  const preloadPath = path.join(__dirname, 'preload.js');
  console.log('Preload path:', preloadPath, 'exists:', fs.existsSync(preloadPath));
  
  const htmlPath = path.join(__dirname, 'html', 'index.html');
  console.log('HTML path:', htmlPath, 'exists:', fs.existsSync(htmlPath));

  try {
    mainWindow = new BrowserWindow({
      width: 1280,
      height: 850,
      minWidth: 1000,
      minHeight: 700,
      icon: iconPath,
      webPreferences: {
        preload: preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false
      },
      titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
      frame: true,
      backgroundColor: '#0a0a0f',
      show: true
    });

    console.log('BrowserWindow created');
    
    mainWindow.loadFile(htmlPath);
    console.log('loadFile called');
    
    mainWindow.on('closed', () => { mainWindow = null; });
    console.log('closed event handler attached');
    
    // Open DevTools for debugging
    mainWindow.webContents.openDevTools();
    console.log('DevTools opened');
    
    console.log('Window created and shown');
  } catch (err) {
    console.error('Error creating window:', err);
    dialog.showErrorBox('Window Creation Error', err.message);
  }
}

app.whenReady().then(async () => {
  console.log('App ready, creating window...');
  try {
    // Skip FFmpeg init for testing
    // await initializeFFmpeg();
    console.log('Creating window...');
    createWindow();
  } catch (err) {
    console.error('Error during startup:', err);
    dialog.showErrorBox('Startup Error', err.message);
  }
}).catch(err => {
  console.error('App whenReady error:', err);
  dialog.showErrorBox('Startup Error', err.message);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
  dialog.showErrorBox('Unhandled Rejection', String(reason));
});

process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception:', err);
  dialog.showErrorBox('Uncaught Exception', err.message);
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });

// ============================================================================
// FFmpeg Initialization
// ============================================================================

async function initializeFFmpeg() {
  // Try to find bundled FFmpeg first
  const candidates = [
    // Bundled (packaged)
    path.join(process.resourcesPath, 'ffmpeg', 'bin', 'ffmpeg.exe'),
    path.join(process.resourcesPath, 'ffmpeg', 'bin', 'ffmpeg'),
    path.join(process.resourcesPath, 'app.asar.unpacked', 'ffmpeg', 'bin', 'ffmpeg.exe'),
    path.join(process.resourcesPath, 'app.asar.unpacked', 'ffmpeg', 'bin', 'ffmpeg'),
    // Development
    path.join(__dirname, 'ffmpeg', 'bin', 'ffmpeg.exe'),
    path.join(__dirname, 'ffmpeg', 'bin', 'ffmpeg'),
    // System
    'ffmpeg'
  ];

  for (const candidate of candidates) {
    if (await testBinary(candidate)) {
      ffmpegPath = candidate;
      break;
    }
  }

  // Find ffprobe
  const ffprobeCandidates = candidates.map(c => c.replace('ffmpeg', 'ffprobe'));
  for (const candidate of ffprobeCandidates) {
    if (await testBinary(candidate)) {
      ffprobePath = candidate;
      break;
    }
  }

  console.log('FFmpeg:', ffmpegPath || 'NOT FOUND');
  console.log('FFprobe:', ffprobePath || 'NOT FOUND');

  if (ffmpegPath) {
    hwAccelInfo = await detectHardwareAcceleration();
    console.log('HW Acceleration:', hwAccelInfo);
  }
}

function testBinary(binPath) {
  return new Promise((resolve) => {
    const child = spawn(binPath, ['-version'], { windowsHide: true });
    child.on('close', (code) => resolve(code === 0));
    child.on('error', () => resolve(false));
    setTimeout(() => resolve(false), 3000);
  });
}

async function detectHardwareAcceleration() {
  if (!ffmpegPath) return null;

  return new Promise((resolve) => {
    const child = spawn(ffmpegPath, ['-hide_banner', '-encoders'], { windowsHide: true });
    let output = '';

    child.stdout.on('data', (data) => { output += data.toString(); });
    child.on('close', () => {
      const result = {
        nvenc: output.includes('h264_nvenc') || output.includes('hevc_nvenc'),
        qsv: output.includes('h264_qsv') || output.includes('hevc_qsv'),
        videotoolbox: output.includes('h264_videotoolbox') || output.includes('hevc_videotoolbox'),
        amf: output.includes('h264_amf') || output.includes('hevc_amf'),
        vaapi: output.includes('h264_vaapi') || output.includes('hevc_vaapi')
      };
      resolve(result);
    });
    child.on('error', () => resolve(null));
  });
}

// ============================================================================
// FFmpeg Execution
// ============================================================================

function runFFmpeg(args, inputPath, outputPath, progressCallback) {
  return new Promise((resolve) => {
    if (!ffmpegPath) {
      resolve({ success: false, error: 'FFmpeg not available' });
      return;
    }

    // Replace placeholder with actual input path
    const finalArgs = args.map(arg => arg === 'INPUT_PLACEHOLDER' ? inputPath : arg);

    const child = spawn(ffmpegPath, finalArgs, {
      windowsHide: true,
      env: { ...process.env, PATH: process.env.PATH }
    });

    let stderr = '';
    let duration = 0;

    child.stderr.on('data', (data) => {
      const text = data.toString();
      stderr += text;

      // Parse progress from FFmpeg output
      if (progressCallback) {
        // Duration detection
        const durMatch = text.match(/Duration: (\d{2}):(\d{2}):(\d{2}\.\d{2})/);
        if (durMatch) {
          duration = parseInt(durMatch[1]) * 3600 + parseInt(durMatch[2]) * 60 + parseFloat(durMatch[3]);
        }

        // Progress parsing
        const timeMatch = text.match(/time=(\d{2}):(\d{2}):(\d{2}\.\d{2})/);
        if (timeMatch && duration > 0) {
          const current = parseInt(timeMatch[1]) * 3600 + parseInt(timeMatch[2]) * 60 + parseFloat(timeMatch[3]);
          const progress = Math.min(current / duration, 1);
          progressCallback(progress);
        }

        // Speed/progress line
        const progMatch = text.match(/frame=\s*\d+.*time=(\d{2}):(\d{2}):(\d{2}\.\d{2})/);
        if (progMatch && duration > 0) {
          const current = parseInt(progMatch[1]) * 3600 + parseInt(progMatch[2]) * 60 + parseFloat(progMatch[3]);
          const progress = Math.min(current / duration, 1);
          progressCallback(progress);
        }
      }
    });

    child.on('close', (code) => {
      const success = code === 0 && fs.existsSync(outputPath);
      if (!success) {
        // Try to extract meaningful error
        const errorLines = stderr.split('\n').filter(l => l.includes('Error') || l.includes('error')).slice(-3);
        resolve({
          success: false,
          error: errorLines.join('\n') || `FFmpeg exited with code ${code}`,
          stderr: stderr.slice(-2000)
        });
      } else {
        resolve({ success: true, outputPath });
      }
    });

    child.on('error', (err) => {
      resolve({ success: false, error: err.message });
    });
  });
}

// ============================================================================
// File Dialog Helpers
// ============================================================================

async function openFileDialog(filters = []) {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile'],
    filters: filters.length ? filters : [
      { name: 'Media Files', extensions: ['mp4', 'mov', 'avi', 'mkv', 'webm', 'mp3', 'wav', 'flac', 'aac', 'ogg', 'm4a', 'jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'tiff'] },
      { name: 'All Files', extensions: ['*'] }
    ]
  });
  if (result.canceled) return { success: false, canceled: true };
  return { success: true, path: result.filePaths[0] };
}

async function openFolderDialog() {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory']
  });
  if (result.canceled) return { success: false, canceled: true };
  return { success: true, path: result.filePaths[0] };
}

// ============================================================================
// IPC Handlers
// ============================================================================

ipcMain.handle('app:get-info', () => ({
  name: APP_NAME,
  version: APP_VERSION,
  platform: process.platform,
  arch: process.arch
}));

ipcMain.handle('app:minimize', () => mainWindow?.minimize());
ipcMain.handle('app:maximize', () => {
  if (mainWindow?.isMaximized()) mainWindow.unmaximize();
  else mainWindow?.maximize();
});
ipcMain.handle('app:close', () => mainWindow?.close());

ipcMain.handle('dialog:open-file', async (_, filters) => openFileDialog(filters));
ipcMain.handle('dialog:open-folder', openFolderDialog);

ipcMain.handle('shell:open-external', async (_, url) => shell.openExternal(url));
ipcMain.handle('shell:show-item-in-folder', async (_, path) => shell.showItemInFolder(path));

// FFmpeg IPC
ipcMain.handle('ffmpeg:check', async () => ({
  available: !!ffmpegPath,
  path: ffmpegPath,
  version: ffmpegPath ? await getFFmpegVersion() : null
}));

ipcMain.handle('ffmpeg:detect-hwaccel', async () => hwAccelInfo);

ipcMain.handle('ffmpeg:run', async (_, args, inputPath, outputPath) => {
  return new Promise((resolve) => {
    // We can't easily do progress callbacks over IPC, so we'll use a simpler approach
    // For progress, we'll use a separate event-based system
    runFFmpeg(args, inputPath, outputPath).then(resolve);
  });
});

// Progress streaming via events
const progressChannels = new Map();

ipcMain.handle('ffmpeg:run-with-progress', async (_, taskId, args, inputPath, outputPath) => {
  return new Promise((resolve) => {
    const channel = `ffmpeg:progress:${taskId}`;
    const progressCallback = (progress) => {
      mainWindow?.webContents.send(channel, { taskId, progress });
    };

    runFFmpeg(args, inputPath, outputPath, progressCallback).then((result) => {
      mainWindow?.webContents.send(`${channel}:done`, { taskId, ...result });
      progressChannels.delete(taskId);
      resolve(result);
    });
  });
});

ipcMain.on('ffmpeg:cancel', (_, taskId) => {
  // Would need to store child process references to kill
  // For now, just clean up
  progressChannels.delete(taskId);
});

async function getFFmpegVersion() {
  if (!ffmpegPath) return null;
  return new Promise((resolve) => {
    const child = spawn(ffmpegPath, ['-version'], { windowsHide: true });
    let output = '';
    child.stdout.on('data', (data) => { output += data.toString(); });
    child.on('close', () => {
      const match = output.match(/ffmpeg version ([\d.]+)/);
      resolve(match ? match[1] : 'unknown');
    });
  });
}

// ============================================================================
// Media Info (using ffprobe)
// ============================================================================

ipcMain.handle('media:get-info', async (_, filePath) => {
  if (!ffprobePath || !fs.existsSync(filePath)) return null;

  return new Promise((resolve) => {
    const child = spawn(ffprobePath, [
      '-v', 'quiet',
      '-print_format', 'json',
      '-show_format',
      '-show_streams',
      filePath
    ], { windowsHide: true });

    let output = '';
    child.stdout.on('data', (data) => { output += data.toString(); });
    child.on('close', (code) => {
      if (code === 0) {
        try {
          const info = JSON.parse(output);
          resolve(parseMediaInfo(info));
        } catch {
          resolve(null);
        }
      } else {
        resolve(null);
      }
    });
  });
});

function parseMediaInfo(info) {
  const format = info.format || {};
  const videoStream = (info.streams || []).find(s => s.codec_type === 'video');
  const audioStream = (info.streams || []).find(s => s.codec_type === 'audio');

  return {
    format: {
      name: format.format_name,
      duration: parseFloat(format.duration) || 0,
      size: parseInt(format.size) || 0,
      bitrate: parseInt(format.bit_rate) || 0
    },
    video: videoStream ? {
      codec: videoStream.codec_name,
      width: videoStream.width,
      height: videoStream.height,
      fps: videoStream.r_frame_rate ? eval(videoStream.r_frame_rate) : 0,
      bitrate: parseInt(videoStream.bit_rate) || 0
    } : null,
    audio: audioStream ? {
      codec: audioStream.codec_name,
      channels: audioStream.channels,
      sampleRate: parseInt(audioStream.sample_rate) || 0,
      bitrate: parseInt(audioStream.bit_rate) || 0
    } : null
  };
}

// ============================================================================
// License IPC (reuse existing)
// ============================================================================

ipcMain.handle('license:activate', async (_, appId, appName, type, key, email) => {
  // Implementation would go here or use existing license-manager
  return { success: false, error: 'Not implemented in main process' };
});

ipcMain.handle('license:validate', async (_, key) => {
  return { valid: false, error: 'Not implemented in main process' };
});

ipcMain.handle('license:get-all', async () => {
  return [];
});



