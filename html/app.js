/**
 * SUYOKA Media Converter â€” Main Application Logic
 * Smart format detection, conversion matrix, queue management, FFmpeg integration
 */

// ============================================================================
// State Management
// ============================================================================

const AppState = {
  file: null,
  fileType: null,
  selectedFormats: new Set(),
  queue: [],
  processing: false,
  settings: {
    outputDir: null,
    hwAccel: true,
    overwrite: true
  }
};

// ============================================================================
// DOM Elements Cache
// ============================================================================

const Elements = {};

const AudioExtractElements = {};

// ============================================================================
// Initialization
// ============================================================================

document.addEventListener('DOMContentLoaded', async () => {
  cacheElements();
  setupEventListeners();
  setupDragAndDrop();
  loadSettings();
  initLicenseSection();
  await checkFFmpeg();
});

// ============================================================================
// Element Caching
// ============================================================================

function cacheElements() {
  Elements.dropZone = document.getElementById('dropZone');
  Elements.dropContent = document.getElementById('dropContent');
  Elements.fileInput = document.getElementById('fileInput');
  Elements.fileInfoCard = document.getElementById('fileInfoCard');
  Elements.fileTypeBadge = document.getElementById('fileTypeBadge');
  Elements.fileName = document.getElementById('fileName');
  Elements.fileMeta = document.getElementById('fileMeta');
  Elements.suggestionsSection = document.getElementById('suggestionsSection');
  Elements.suggestionsContainer = document.getElementById('suggestionsContainer');
  Elements.audioExtractSection = document.getElementById('audioExtractSection');
  Elements.audioExtractCard = document.getElementById('audioExtractCard');
  Elements.audioExtractBtn = document.getElementById('audioExtractBtn');
  Elements.audioExtractQuality = document.getElementById('audioExtractQuality');
  Elements.audioExtractFormat = document.getElementById('audioExtractFormat');
  Elements.matrixSection = document.getElementById('matrixSection');
  Elements.conversionMatrix = document.getElementById('conversionMatrix');
  Elements.matrixFilters = document.querySelectorAll('.matrix-filters .sy-tab');
  Elements.queueSection = document.getElementById('queueSection');
  Elements.queueList = document.getElementById('queueList');
  Elements.queueEmpty = document.getElementById('queueEmpty');
  Elements.clearQueueBtn = document.getElementById('clearQueueBtn');
  Elements.startQueueBtn = document.getElementById('startQueueBtn');
  Elements.startQueueLabel = document.getElementById('startQueueLabel');
}

// ============================================================================
// Event Listeners
// ============================================================================

function setupEventListeners() {
  // File input
  Elements.fileInput.addEventListener('change', (e) => {
    if (e.target.files.length) handleFile(e.target.files[0]);
  });

  // Drop zone click
  Elements.dropZone.addEventListener('click', (e) => {
    if (e.target === Elements.dropZone || e.target === Elements.dropContent || e.target.closest('.drop-content')) {
      Elements.fileInput.click();
    }
  });

  // Keyboard activation
  Elements.dropZone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      Elements.fileInput.click();
    }
  });

  // Matrix filters
  Elements.matrixFilters.forEach(btn => {
    btn.addEventListener('click', () => setMatrixFilter(btn.dataset.filter));
  });

  // Queue actions
  Elements.clearQueueBtn.addEventListener('click', clearQueue);
  Elements.startQueueBtn.addEventListener('click', startQueue);

  // Theme toggle
  window.toggleTheme = toggleTheme;
  window.clearFile = clearFile;
}

// ============================================================================
// Drag & Drop
// ============================================================================

function setupDragAndDrop() {
  ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(event => {
    Elements.dropZone.addEventListener(event, (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
  });

  ['dragenter', 'dragover'].forEach(event => {
    Elements.dropZone.addEventListener(event, () => {
      Elements.dropZone.classList.add('sy-drag-active');
    });
  });

  ['dragleave', 'drop'].forEach(event => {
    Elements.dropZone.addEventListener(event, () => {
      Elements.dropZone.classList.remove('sy-drag-active');
    });
  });

  Elements.dropZone.addEventListener('drop', (e) => {
    const files = e.dataTransfer.files;
    if (files.length) handleFile(files[0]);
  });
}

// ============================================================================
// File Handling
// ============================================================================

function handleFile(file) {
  if (!file) return;

  // Validate file size (2GB limit)
  const maxSize = 2 * 1024 * 1024 * 1024;
  if (file.size > maxSize) {
    SyToast.show({ type: 'error', title: 'File too large', message: 'Maximum file size is 2GB' });
    return;
  }

  AppState.file = file;
  AppState.fileType = SyFormat.detect(file.name, file.type);
  AppState.selectedFormats.clear();

  renderFileInfo();
  renderSuggestions();
  renderConversionMatrix();

  // Show sections with animation
  showSection(Elements.suggestionsSection);
  showSection(Elements.matrixSection);
  showSection(Elements.queueSection);
  updateAudioExtractPanel();

  SyToast.show({
    type: 'success',
    title: 'File loaded',
    message: `${file.name} (${SyFormat.getCategoryLabel(AppState.fileType)})`
  });
}

function renderFileInfo() {
  const { file, fileType } = AppState;
  Elements.fileTypeBadge.innerHTML = SyFormat.getIcon(fileType);
  Elements.fileTypeBadge.className = `file-type-badge ${fileType}`;
  Elements.fileName.textContent = file.name;
  Elements.fileMeta.innerHTML = `
    <span>${formatFileSize(file.size)}</span>
    <span>${SyFormat.getCategoryLabel(fileType)}</span>
    ${file.type ? `<span>${file.type}</span>` : ''}
  `;

  Elements.dropContent.classList.add('sy-hidden');
  Elements.fileInfoCard.classList.remove('sy-hidden');
}

function clearFile() {
  AppState.file = null;
  AppState.fileType = null;
  AppState.selectedFormats.clear();

  Elements.dropContent.classList.remove('sy-hidden');
  Elements.fileInfoCard.classList.add('sy-hidden');
  Elements.fileInput.value = '';

  hideSection(Elements.suggestionsSection);
  hideSection(Elements.matrixSection);
  hideSection(Elements.audioExtractSection);
}

// ============================================================================
// Smart Suggestions (with priority Audio Extraction for video)
// ============================================================================

function renderSuggestions() {
  const { fileType } = AppState;
  if (!fileType || fileType === 'unknown') return;

  const conversions = CONVERSION_MATRIX[fileType]?.conversions;
  if (!conversions) return;

  const suggestions = [];

  // PRIORITY: If video file, put MP3 extraction FIRST and prominent
  if (fileType === 'video' && conversions.audio && conversions.audio.mp3) {
    const mp3Info = conversions.audio.mp3;
    suggestions.push({
      format: 'mp3',
      category: 'audio',
      ...mp3Info,
      priority: true,
      label: 'Extract Audio â†’ MP3 (320 kbps)',
      hint: 'Best for: podcasts, music, voice notes'
    });
  }

  // Get recommended formats from each output category
  for (const [category, formats] of Object.entries(conversions)) {
    const recommended = Object.entries(formats)
      .filter(([, info]) => info.recommended)
      .map(([format, info]) => ({ format, category, ...info }));

    // Skip MP3 audio if already added as priority
    const filtered = recommended.filter(r => !(category === 'audio' && format === 'mp3' && fileType === 'video'));
    suggestions.push(...filtered.slice(0, 1)); // Top 1 per category
  }

  // Limit to 4 suggestions
  const topSuggestions = suggestions.slice(0, 4);

  Elements.suggestionsContainer.innerHTML = topSuggestions.map((s, i) => `
    <button class="sy-suggestion-btn ${s.priority ? 'sy-suggestion-btn-primary' : (i === 0 ? 'sy-suggestion-btn-primary' : '')}" 
            onclick="addToQueue('${s.category}', '${s.format}')" 
            role="listitem"
            style="animation-delay: ${i * 60}ms"
            ${s.priority ? 'data-priority="true"' : ''}>
      <div class="sy-suggestion-icon">${getFormatIcon(s.format, s.category)}</div>
      <span class="sy-suggestion-label">${s.label}</span>
      <span class="sy-suggestion-hint">${s.hint || categoryLabel(s.category)}</span>
    </button>
  `).join('');

  SyAnimate.stagger(Elements.suggestionsContainer.children, 60, 'sy-animate-scale-in');
}

function getFormatIcon(format, category) {
  const icons = {
    video: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2"/></svg>',
    audio: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M11 5v6a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-6"/><path d="M9 8v8"/><path d="M14 5v14"/></svg>',
    image: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>'
  };
  return icons[category] || icons.video;
}

function categoryLabel(cat) {
  return { video: 'Video', audio: 'Audio', image: 'Image' }[cat] || cat;
}

// ============================================================================
// Conversion Matrix
// ============================================================================

function renderConversionMatrix() {
  const { fileType } = AppState;
  if (!fileType || fileType === 'unknown') return;

  const conversions = CONVERSION_MATRIX[fileType]?.conversions;
  if (!conversions) return;

  const groups = [];

  for (const [category, formats] of Object.entries(conversions)) {
    const formatCards = Object.entries(formats).map(([format, info]) => {
      const isSelected = AppState.selectedFormats.has(`${category}:${format}`);
      const isRecommended = info.recommended;
      const isLossless = info.lossless;
      const isModern = info.modern;
      const isHighQuality = info.highQuality;

      let badges = [];
      if (isRecommended) badges.push('<span class="sy-format-badge recommended">Recommended</span>');
      if (isLossless) badges.push('<span class="sy-format-badge lossless">Lossless</span>');
      if (isModern) badges.push('<span class="sy-format-badge modern">Modern</span>');
      if (isHighQuality) badges.push('<span class="sy-format-badge high-quality">Pro Quality</span>');

      return `
        <button class="sy-format-card ${isSelected ? 'sy-selected' : ''} ${isRecommended ? 'sy-recommended' : ''}" 
                onclick="toggleFormat('${category}', '${format}')" 
                role="listitem"
                aria-pressed="${isSelected}"
                ${isSelected ? 'aria-label="Selected"' : ''}>
          <div class="sy-format-icon">${getFormatIcon(format, category)}</div>
          <span class="sy-format-name">${info.label}</span>
          <div class="sy-format-badges">${badges.join('')}</div>
        </button>
      `;
    }).join('');

    groups.push(`
      <details class="sy-conversion-group" data-category="${category}" open>
        <summary class="sy-conversion-group-header">
          <div class="sy-conversion-group-title">
            <span class="sy-conversion-group-icon ${category}">${getCategoryIcon(category)}</span>
            <span>${categoryLabel(category)} Output</span>
          </div>
          <span class="sy-conversion-group-count">${Object.keys(formats).length} formats</span>
          <svg class="sy-conversion-group-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <polyline points="6 9 12 15 18 9"/>
          </svg>
        </summary>
        <div class="sy-conversion-group-body" role="list">${formatCards}</div>
      </details>
    `);
  }

  Elements.conversionMatrix.innerHTML = groups.join('');

  // Stagger animation
  const groupsElements = Elements.conversionMatrix.querySelectorAll('.sy-conversion-group');
  SyAnimate.stagger(groupsElements, 80, 'sy-animate-fade-up');
}

function getCategoryIcon(category) {
  const icons = {
    video: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2"/></svg>',
    audio: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M11 5v6a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-6"/><path d="M9 8v8"/><path d="M14 5v14"/></svg>',
    image: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>'
  };
  return icons[category] || icons.video;
}

function toggleFormat(category, format) {
  const key = `${category}:${format}`;
  if (AppState.selectedFormats.has(key)) {
    AppState.selectedFormats.delete(key);
  } else {
    AppState.selectedFormats.add(key);
  }
  renderConversionMatrix();
  updateQueueButtons();
}

function setMatrixFilter(filter) {
  Elements.matrixFilters.forEach(btn => {
    const active = btn.dataset.filter === filter;
    btn.classList.toggle('sy-tab-active', active);
    btn.setAttribute('aria-selected', active);
  });

  const groups = Elements.conversionMatrix.querySelectorAll('.sy-conversion-group');
  groups.forEach(group => {
    const category = group.dataset.category;
    const hidden = filter !== 'all' && category !== filter;
    group.classList.toggle('sy-filter-hidden', hidden);
  });
}

// ============================================================================
// Queue Management
// ============================================================================

function addToQueue(category, format) {
  if (!AppState.file) return;

  const preset = getConversionPreset(AppState.fileType, category, format);
  if (!preset) {
    SyToast.show({ type: 'error', title: 'Invalid conversion', message: 'This conversion is not supported' });
    return;
  }

  const queueItem = {
    id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    file: AppState.file,
    fileType: AppState.fileType,
    inputPath: null, // Will be set when processing
    outputFormat: format,
    outputCategory: category,
    preset,
    status: 'pending',
    progress: 0,
    outputPath: null,
    error: null
  };

  AppState.queue.push(queueItem);
  renderQueue();
  updateQueueButtons();

  SyToast.show({
    type: 'success',
    title: 'Added to queue',
    message: `${format.toUpperCase()} (${categoryLabel(category)})`
  });
}

function renderQueue() {
  if (AppState.queue.length === 0) {
    Elements.queueList.innerHTML = '';
    Elements.queueList.classList.add('sy-hidden');
    Elements.queueEmpty.classList.remove('sy-hidden');
    return;
  }

  Elements.queueList.classList.remove('sy-hidden');
  Elements.queueEmpty.classList.add('sy-hidden');

  Elements.queueList.innerHTML = AppState.queue.map((item, index) => `
    <div class="sy-queue-item ${item.status}" data-queue-id="${item.id}" role="listitem" draggable="true">
      <button class="sy-queue-drag" aria-label="Drag to reorder" tabindex="-1">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M7 12h10M12 7v10"/></svg>
      </button>
      <div class="sy-queue-file">
        <div class="sy-queue-file-name">${item.file.name}</div>
        <div class="sy-queue-file-meta">
          <span>${formatFileSize(item.file.size)}</span>
          <span>${categoryLabel(item.outputCategory)} â†’ ${item.preset.label}</span>
        </div>
      </div>
      <div class="sy-queue-format">
        <select class="sy-queue-format-select" onchange="updateQueueFormat('${item.id}', this.value)" aria-label="Output format">
          ${getFormatOptions(item.fileType, item.outputCategory, item.outputFormat)}
        </select>
      </div>
      <div class="sy-queue-progress ${item.status === 'processing' ? 'sy-visible' : ''}" role="progressbar" aria-valuenow="${item.progress}" aria-valuemin="0" aria-valuemax="100">
        <div class="sy-queue-progress-bar" style="width: ${item.progress}%"></div>
      </div>
      <div class="sy-queue-actions">
        <button class="sy-queue-btn" onclick="moveQueueItem('${item.id}', -1)" aria-label="Move up" ${index === 0 ? 'disabled' : ''}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M18 15l-6-6-6 6"/></svg>
        </button>
        <button class="sy-queue-btn" onclick="moveQueueItem('${item.id}', 1)" aria-label="Move down" ${index === AppState.queue.length - 1 ? 'disabled' : ''}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M6 9l6 6 6-6"/></svg>
        </button>
        <button class="sy-queue-btn delete" onclick="removeFromQueue('${item.id}')" aria-label="Remove from queue">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M6 6l12 12M6 18L18 6"/></svg>
        </button>
      </div>
    </div>
  `).join('');

  // Setup drag and drop for queue
  setupQueueDragDrop();
}

function getFormatOptions(inputType, currentCategory, selectedFormat) {
  const conversions = CONVERSION_MATRIX[inputType]?.conversions?.[currentCategory];
  if (!conversions) return '';

  return Object.entries(conversions).map(([format, info]) => `
    <option value="${format}" ${format === selectedFormat ? 'selected' : ''}>${info.label}</option>
  `).join('');
}

function updateQueueFormat(queueId, newFormat) {
  const item = AppState.queue.find(q => q.id === queueId);
  if (!item) return;

  const preset = getConversionPreset(item.fileType, item.outputCategory, newFormat);
  if (!preset) return;

  item.outputFormat = newFormat;
  item.preset = preset;
  item.status = 'pending';
  item.progress = 0;
  item.error = null;

  renderQueue();
  SyToast.show({ type: 'info', title: 'Format updated', message: `${newFormat.toUpperCase()}` });
}

function moveQueueItem(queueId, direction) {
  const index = AppState.queue.findIndex(q => q.id === queueId);
  if (index === -1) return;
  const newIndex = index + direction;
  if (newIndex < 0 || newIndex >= AppState.queue.length) return;

  [AppState.queue[index], AppState.queue[newIndex]] = [AppState.queue[newIndex], AppState.queue[index]];
  renderQueue();
}

function removeFromQueue(queueId) {
  AppState.queue = AppState.queue.filter(q => q.id !== queueId);
  renderQueue();
  updateQueueButtons();
}

function clearQueue() {
  AppState.queue = [];
  renderQueue();
  updateQueueButtons();
}

function updateQueueButtons() {
  const hasItems = AppState.queue.length > 0;
  const hasSelected = AppState.selectedFormats.size > 0;

  Elements.clearQueueBtn.disabled = !hasItems;
  Elements.startQueueBtn.disabled = !hasItems || AppState.processing;

  if (AppState.processing) {
    Elements.startQueueLabel.textContent = 'Processing...';
    Elements.startQueueBtn.innerHTML = `
      <svg class="sy-spin" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
        <circle cx="12" cy="12" r="10" stroke-opacity="0.25"/>
        <path d="M12 2a10 10 0 0 1 10 10" stroke-linecap="round"/>
      </svg>
      Processing...
    `;
  } else {
    Elements.startQueueLabel.textContent = `Start Queue (${AppState.queue.length})`;
    Elements.startQueueBtn.innerHTML = `
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polygon points="5 3 19 12 5 21 5 3"/></svg>
      <span id="startQueueLabel">Start Queue (${AppState.queue.length})</span>
    `;
  }
}

// ============================================================================
// Audio Extraction (Video â†’ MP3 Priority)
// ============================================================================

async function extractAudio() {
  if (!AppState.file || AppState.fileType !== 'video') {
    SyToast.show({ type: 'error', title: 'No video file', message: 'Please select a video file first' });
    return;
  }

  const quality = Elements.audioExtractQuality?.value || '320k';
  const format = Elements.audioExtractFormat?.value || 'mp3';

  // Add to queue with audio extraction preset
  const preset = getConversionPreset(AppState.fileType, 'audio', format);
  if (!preset) {
    SyToast.show({ type: 'error', title: 'Not supported', message: 'Audio extraction not available' });
    return;
  }

  // Override preset with selected quality and format-specific encoder
  const encoderMap = {
    mp3: 'libmp3lame',
    aac: 'aac',
    m4a: 'aac',
    ogg: 'libvorbis',
    flac: 'flac',
    wav: 'pcm_s16le'
  };
  const encoder = encoderMap[format] || 'libmp3lame';
  let qualityFlag = '';
  if (format === 'mp3' || format === 'aac' || format === 'm4a') {
    qualityFlag = `-b:a ${quality}`;
  } else if (format === 'ogg') {
    // OGG uses quality scale -q:a (0-10), map bitrate to quality
    const qMap = { '128k': '4', '192k': '5', '256k': '6', '320k': '7' };
    qualityFlag = `-q:a ${qMap[quality] || '5'}`;
  }
  // FLAC and WAV are lossless, no quality flag needed

  const audioPreset = { ...preset, preset: `-vn -c:a ${encoder} ${qualityFlag}`.trim() };

  const queueItem = {
    id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    file: AppState.file,
    fileType: AppState.fileType,
    inputPath: null,
    outputFormat: format,
    outputCategory: 'audio',
    preset: audioPreset,
    status: 'pending',
    progress: 0,
    outputPath: null,
    error: null
  };

  AppState.queue.push(queueItem);
  renderQueue();
  updateQueueButtons();

  SyToast.show({
    type: 'success',
    title: 'Added to queue',
    message: `Extract Audio â†’ ${format.toUpperCase()} (${quality})`
  });

  // Auto-start if queue was empty
  if (AppState.queue.length === 1) {
    await startQueue();
  }
}

// Show/hide audio extract panel based on file type
function updateAudioExtractPanel() {
  if (!Elements.audioExtractSection || !Elements.audioExtractCard) return;

  if (AppState.fileType === 'video') {
    showSection(Elements.audioExtractSection);
  } else {
    hideSection(Elements.audioExtractSection);
  }
}

// ============================================================================
// Queue Drag & Drop
// ============================================================================

function setupQueueDragDrop() {
  const items = Elements.queueList.querySelectorAll('.sy-queue-item');

  items.forEach(item => {
    item.addEventListener('dragstart', (e) => {
      item.classList.add('sy-dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', item.dataset.queueId);
    });

    item.addEventListener('dragend', () => {
      item.classList.remove('sy-dragging');
      items.forEach(i => i.classList.remove('sy-drag-over'));
    });

    item.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      item.classList.add('sy-drag-over');
    });

    item.addEventListener('dragleave', () => {
      item.classList.remove('sy-drag-over');
    });

    item.addEventListener('drop', (e) => {
      e.preventDefault();
      item.classList.remove('sy-drag-over');
      const draggedId = e.dataTransfer.getData('text/plain');
      if (draggedId && draggedId !== item.dataset.queueId) {
        reorderQueue(draggedId, item.dataset.queueId);
      }
    });
  });
}

function reorderQueue(draggedId, targetId) {
  const draggedIndex = AppState.queue.findIndex(q => q.id === draggedId);
  const targetIndex = AppState.queue.findIndex(q => q.id === targetId);
  if (draggedIndex === -1 || targetIndex === -1) return;

  const [draggedItem] = AppState.queue.splice(draggedIndex, 1);
  AppState.queue.splice(targetIndex, 0, draggedItem);
  renderQueue();
}

// ============================================================================
// FFmpeg Integration
// ============================================================================

async function checkFFmpeg() {
  try {
    const result = await window.suyoka.ffmpeg.check();
    if (result.available) {
      SyToast.show({ type: 'success', title: 'FFmpeg ready', message: `Version ${result.version}`, duration: 3000 });
      detectHardwareAccel();
    } else {
      SyToast.show({ type: 'warning', title: 'FFmpeg not found', message: 'Some conversions may not work', duration: 5000 });
    }
  } catch (e) {
    console.error('FFmpeg check failed:', e);
  }
}

async function detectHardwareAccel() {
  try {
    const result = await window.suyoka.ffmpeg.detectHWAccel();
    console.log('HW Accel:', result);
    // Store for use in conversion
    AppState.hwAccel = result;
  } catch (e) {
    console.error('HW Accel detection failed:', e);
  }
}

async function startQueue() {
  if (AppState.processing || AppState.queue.length === 0) return;

  AppState.processing = true;
  updateQueueButtons();

  // Pick output directory
  const dirResult = await window.suyoka.dialog.openFolder();
  if (!dirResult.success) {
    AppState.processing = false;
    updateQueueButtons();
    return;
  }
  AppState.settings.outputDir = dirResult.path;

  // Process queue sequentially
  for (const item of AppState.queue) {
    if (item.status === 'completed') continue;
    await processQueueItem(item);
    if (!AppState.processing) break; // Cancelled
  }

  AppState.processing = false;
  updateQueueButtons();

  SyToast.show({
    type: 'success',
    title: 'Queue complete',
    message: 'All conversions finished'
  });
}

async function processQueueItem(item) {
  item.status = 'processing';
  item.progress = 0;
  renderQueue();

  try {
    // Generate output path
    const baseName = item.file.name.replace(/\.[^/.]+$/, '');
    const outputName = `${baseName}_${item.outputFormat}.${item.outputFormat}`;
    const outputPath = path.join(AppState.settings.outputDir, outputName);

    // Build FFmpeg command
    const args = buildFFmpegArgs(item, outputPath);

    // Execute
    const result = await window.suyoka.ffmpeg.run(args, (progress) => {
      item.progress = Math.round(progress * 100);
      renderQueue();
    });

    if (result.success) {
      item.status = 'completed';
      item.progress = 100;
      item.outputPath = outputPath;
      SyToast.show({ type: 'success', title: 'Conversion complete', message: outputName });
    } else {
      throw new Error(result.error || 'Conversion failed');
    }
  } catch (error) {
    item.status = 'error';
    item.error = error.message;
    SyToast.show({ type: 'error', title: 'Conversion failed', message: error.message });
  }

  renderQueue();
}

function buildFFmpegArgs(item, outputPath) {
  const { preset, outputCategory, outputFormat, fileType } = item;
  const args = ['-y']; // Overwrite

  // Hardware acceleration
  if (AppState.settings.hwAccel && AppState.hwAccel) {
    const hw = AppState.hwAccel;
    if (hw.nvenc) args.push('-hwaccel', 'cuda', '-hwaccel_output_format', 'cuda');
    else if (hw.qsv) args.push('-hwaccel', 'qsv');
    else if (hw.videotoolbox) args.push('-hwaccel', 'videotoolbox');
  }

  // Input (will be replaced with actual file path)
  args.push('-i', 'INPUT_PLACEHOLDER');

  // Preset arguments
  if (preset.preset) {
    args.push(...preset.preset.split(' ').filter(Boolean));
  }

  // Output format specific
  if (outputCategory === 'audio' && preset.extractAudio) {
    args.push('-vn'); // No video
  }
  if (outputCategory === 'video' && outputFormat === 'gif') {
    args.push('-filter_complex', 'fps=15,scale=480:-1:flags=lanczos');
  }

  // Output path
  args.push(outputPath);

  return args;
}

// ============================================================================
// Section Visibility Helpers
// ============================================================================

function showSection(el) {
  if (!el) return;
  el.classList.remove('sy-hidden');
  requestAnimationFrame(() => {
    el.style.animation = 'sy-fade-up var(--sy-duration-normal) var(--sy-ease-out) both';
  });
}

function hideSection(el) {
  if (!el) return;
  el.style.animation = 'sy-fade-down var(--sy-duration-fast) var(--sy-ease-sharp) reverse';
  el.addEventListener('animationend', () => el.classList.add('sy-hidden'), { once: true });
}

// ============================================================================
// Settings Persistence
// ============================================================================

function loadSettings() {
  try {
    const saved = localStorage.getItem('suyoka-media-converter-settings');
    if (saved) {
      AppState.settings = { ...AppState.settings, ...JSON.parse(saved) };
    }
  } catch (e) {
    console.error('Failed to load settings:', e);
  }
}

function saveSettings() {
  try {
    localStorage.setItem('suyoka-media-converter-settings', JSON.stringify(AppState.settings));
  } catch (e) {
    console.error('Failed to save settings:', e);
  }
}

// ============================================================================
// License Management (from existing)
// ============================================================================

async function initLicenseSection() {
  const licenseSection = document.getElementById('license');
  if (!licenseSection) return;

  // Load licenses from LicenseManager if available
  if (window.LicenseManager) {
    const licenses = await LicenseManager.getLicenses();
    renderMyLicenses(licenses);
  }
}

function renderMyLicenses(licenses) {
  const listDiv = document.getElementById('my-licenses-list');
  if (!listDiv) return;

  if (!licenses || licenses.length === 0) {
    listDiv.innerHTML = '<p class="sy-empty-message">No active licenses.</p>';
    return;
  }

  listDiv.innerHTML = licenses.map(license => {
    const expired = LicenseManager.isExpired(license);
    const statusClass = expired ? 'expired' : 'active';
    const statusText = expired ? 'Expired' : 'Active';
    return `
      <div class="license-item">
        <div class="license-item-info">
          <div class="license-item-name">${license.appName}</div>
          <div class="license-item-key">${license.key}</div>
        </div>
        <span class="license-item-status ${statusClass}">${statusText}</span>
      </div>
    `;
  }).join('');
}

function showLicenseResult(element, type, message) {
  element.className = `license-result ${type} sy-visible`;
  element.textContent = message;
  setTimeout(() => { element.classList.remove('sy-visible'); }, 8000);
}

async function activateLicense() {
  const appId = 'suyoka-media-converter';
  const appName = 'SUYOKA Media Converter';
  const keyInput = document.getElementById('license-key-input');
  const emailInput = document.getElementById('license-email-input');
  const typeSelect = document.getElementById('license-type-select');
  const resultDiv = document.getElementById('license-result');

  if (!keyInput || !emailInput || !typeSelect || !resultDiv) return;

  const rawKey = keyInput.value.trim();
  const email = emailInput.value.trim();
  const licenseType = typeSelect.value;

  if (!rawKey || rawKey.length < 15) {
    showLicenseResult(resultDiv, 'error', 'Enter a valid license code.');
    return;
  }
  if (!email || !email.includes('@')) {
    showLicenseResult(resultDiv, 'error', 'Enter a valid email.');
    return;
  }

  if (!window.LicenseManager) {
    showLicenseResult(resultDiv, 'error', 'License system not available.');
    return;
  }

  const result = LicenseManager.activate(appId, appName, licenseType, rawKey, email);
  if (result.success) {
    showLicenseResult(resultDiv, 'success', `License activated!\n\nKey: ${result.license.key}\nType: ${licenseType}\nDevice: ${result.license.deviceId}`);
    keyInput.value = '';
    renderMyLicenses(LicenseManager.getLicenses());
  } else {
    showLicenseResult(resultDiv, 'error', result.error);
  }
}

async function validateLicense() {
  const keyInput = document.getElementById('validate-key-input');
  const resultDiv = document.getElementById('validate-result');
  if (!keyInput || !resultDiv) return;

  const rawKey = keyInput.value.trim();
  if (!rawKey || rawKey.length < 15) {
    showLicenseResult(resultDiv, 'error', 'Enter a valid license code.');
    return;
  }

  if (!window.LicenseManager) {
    showLicenseResult(resultDiv, 'error', 'License system not available.');
    return;
  }

  const result = LicenseManager.validate(rawKey);
  if (result.valid) {
    showLicenseResult(resultDiv, 'success', `Valid license.\n\nApp: ${result.license.appName}\nType: ${result.license.type}`);
  } else {
    showLicenseResult(resultDiv, 'error', result.error);
  }
}

// ============================================================================
// Theme Toggle
// ============================================================================

function toggleTheme() {
  document.body.classList.toggle('light-theme');
  localStorage.setItem('suyoka-theme', document.body.classList.contains('light-theme') ? 'light' : 'dark');
}

// Load saved theme
if (localStorage.getItem('suyoka-theme') === 'light') {
  document.body.classList.add('light-theme');
}

// ============================================================================
// Utility: File Size Formatting
// ============================================================================

function formatFileSize(bytes) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}

// ============================================================================
// Utility: path.join (browser polyfill)
// ============================================================================

const path = {
  join: (...parts) => parts.join('/').replace(/\/+/g, '/'),
  dirname: (p) => p.split('/').slice(0, -1).join('/') || '/',
  basename: (p) => p.split('/').pop(),
  extname: (p) => {
    const base = path.basename(p);
    const idx = base.lastIndexOf('.');
    return idx >= 0 ? base.slice(idx) : '';
  }
};
