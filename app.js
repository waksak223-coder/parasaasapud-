(() => {
  "use strict";

  const screen = document.getElementById("screenElements");
  const emptyState = document.getElementById("emptyState");
  const frameLayer = document.getElementById("frameLayer");
  const artCanvas = document.getElementById("artCanvas");
  const artContext = artCanvas.getContext("2d", { alpha: true });
  const properties = document.getElementById("propertyContent");
  const layersList = document.getElementById("layersList");
  const layerCount = document.getElementById("layerCount");
  const selectionStatus = document.getElementById("selectionStatus");
  const toast = document.getElementById("toast");
  const STORAGE_KEY = "pixelcraft-design-v1";
  const DEFAULT_RESOLUTION = 256;
  const MAX_BRUSH_SIZE = 1000;
  const MAX_RESOLUTION_SIDE = 4096;
  const MAX_PIXEL_COUNT = 4_194_304;
  const MAX_REFERENCE_IMAGE_LENGTH = 1_000_000;
  const MAX_REFERENCE_IMAGE_FILE_SIZE = 50 * 1024 * 1024;
  const ASSET_DATABASE_NAME = "pixelcraft-assets-v1";
  const REFERENCE_IMAGE_STORE = "referenceImages";
  const MAX_ANIMATION_FRAMES = 120;
  const MAX_ART_LAYERS = 64;
  const MAX_VECTOR_OBJECTS = 20_000;
  const defaults = {
    text: { label: "Hello, world!", width: 150, height: 28, color: "#292635", fontSize: 20 },
    button: { label: "Get started", width: 132, height: 42, color: "#7757d7", fontSize: 13 },
    image: { label: "Image", width: 120, height: 100, color: "#e7e0f1" },
    input: { label: "Enter your email", width: 210, height: 42, color: "#ffffff", fontSize: 12 },
    container: { label: "", width: 180, height: 120, color: "#f6f3fb" },
    divider: { label: "", width: 180, height: 2, color: "#e3dfe9" },
    icon: { label: "✦", width: 36, height: 36, color: "#8a67d0", fontSize: 28 },
    avatar: { label: "👤", width: 48, height: 48, color: "#eddefd", fontSize: 22 },
    row: { label: "Row", width: 200, height: 64, color: "#f7f3ff", fontSize: 10 },
    column: { label: "Column", width: 150, height: 100, color: "#f7f3ff", fontSize: 10 }
  };
  const icons = { text: "T", button: "▰", image: "▧", input: "▤", container: "□", divider: "━", icon: "✦", avatar: "◉", row: "▥", column: "▤" };
  const friendly = { text: "Text", button: "Button", image: "Image", input: "Input", container: "Container", divider: "Divider", icon: "Icon", avatar: "Avatar", row: "Row", column: "Column" };
  let elements = [];
  let frames = [];
  let selectedId = null;
  let selectedFrameId = null;
  let paintColor = "#7757d7";
  let brushSize = 1;
  let brushSizeWheelDelta = 0;
  let paintMode = false;
  let activeTool = "brush";
  let selectedVectorId = null;
  let pixelSelection = new Map();
  let pixelClipboard = null;
  let selectionMode = "new";
  let selectionGesture = null;
  let vectorDraft = null;
  let activeTab = "frames";
  let gridVisible = true;
  let artZoom = 1;
  let painting = false;
  let paintingFrameId = null;
  let vectorGesture = null;
  let lastPaintPoint = null;
  let lastBrushCursorPoint = null;
  let brushCursorFrameId = null;
  let strokeChanged = false;
  let zoom = 1;
  let toastTimer;
  let history = [];
  let historyIndex = -1;
  let dragState = null;
  let playbackTimer = null;
  let playing = false;
  let animationClipboard = null;
  const referenceImageUrls = new Map();
  const loadingReferenceImages = new Set();
  const missingReferenceImages = new Set();

  function snapshot() {
    history = history.slice(0, historyIndex + 1);
    history.push(JSON.stringify({ elements, frames }));
    if (history.length > 50) history.shift();
    historyIndex = history.length - 1;
    persist();
    updateHistoryButtons();
  }

  function persist() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ elements, frames })); }
    catch (error) { notify("Could not save your design in this browser."); }
  }

  function openAssetDatabase() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error("This browser does not support persistent high-resolution images."));
        return;
      }
      const request = window.indexedDB.open(ASSET_DATABASE_NAME, 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(REFERENCE_IMAGE_STORE)) {
          request.result.createObjectStore(REFERENCE_IMAGE_STORE);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Could not open image storage."));
      request.onblocked = () => reject(new Error("Image storage is blocked by another open editor tab."));
    });
  }

  async function saveReferenceImage(id, file) {
    const database = await openAssetDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(REFERENCE_IMAGE_STORE, "readwrite");
      transaction.objectStore(REFERENCE_IMAGE_STORE).put(file, id);
      transaction.oncomplete = () => { database.close(); resolve(); };
      transaction.onerror = () => { database.close(); reject(transaction.error || new Error("Could not save image data.")); };
      transaction.onabort = () => { database.close(); reject(transaction.error || new Error("Image storage aborted the save.")); };
    });
  }

  async function readReferenceImage(id) {
    const database = await openAssetDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(REFERENCE_IMAGE_STORE, "readonly");
      const request = transaction.objectStore(REFERENCE_IMAGE_STORE).get(id);
      let image = null;
      request.onsuccess = () => { image = request.result || null; };
      request.onerror = () => { database.close(); reject(request.error || new Error("Could not read saved image data.")); };
      transaction.oncomplete = () => { database.close(); resolve(image); };
      transaction.onerror = () => { database.close(); reject(transaction.error || new Error("Could not read saved image data.")); };
    });
  }

  async function deleteReferenceImageRecord(id) {
    const database = await openAssetDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(REFERENCE_IMAGE_STORE, "readwrite");
      transaction.objectStore(REFERENCE_IMAGE_STORE).delete(id);
      transaction.oncomplete = () => { database.close(); resolve(); };
      transaction.onerror = () => { database.close(); reject(transaction.error || new Error("Could not remove saved image data.")); };
      transaction.onabort = () => { database.close(); reject(transaction.error || new Error("Image storage aborted the removal.")); };
    });
  }

  async function cleanupUnusedReferenceImages() {
    const usedIds = new Set(frames.map(frame => frame.referenceImageId).filter(Boolean));
    history.forEach(entry => {
      const saved = JSON.parse(entry);
      if (!Array.isArray(saved) && Array.isArray(saved.frames)) {
        saved.frames.forEach(frame => { if (frame.referenceImageId) usedIds.add(frame.referenceImageId); });
      }
    });
    const database = await openAssetDatabase();
    const keys = await new Promise((resolve, reject) => {
      const transaction = database.transaction(REFERENCE_IMAGE_STORE, "readonly");
      const request = transaction.objectStore(REFERENCE_IMAGE_STORE).getAllKeys();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Could not inspect saved images."));
      transaction.oncomplete = () => database.close();
      transaction.onerror = () => { database.close(); reject(transaction.error || new Error("Could not inspect saved images.")); };
    });
    const unusedIds = keys.filter(id => typeof id === "string" && !usedIds.has(id));
    for (const id of unusedIds) {
      await deleteReferenceImageRecord(id);
      const url = referenceImageUrls.get(id);
      if (url) URL.revokeObjectURL(url);
      referenceImageUrls.delete(id);
      missingReferenceImages.delete(id);
    }
  }

  function scheduleReferenceImageCleanup() {
    cleanupUnusedReferenceImages().catch(error => notify(`Could not clean up saved tracing images: ${error.message}`));
  }

  function restore() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          elements = parsed.filter(item => item && defaults[item.type] && Number.isFinite(item.x) && Number.isFinite(item.y));
        } else if (parsed && typeof parsed === "object") {
          if (Array.isArray(parsed.elements)) elements = parsed.elements.filter(item => item && defaults[item.type] && Number.isFinite(item.x) && Number.isFinite(item.y));
          if (Array.isArray(parsed.frames)) frames = parsed.frames.map(validateFrame).filter(Boolean);
          else if (Array.isArray(parsed.pixels)) migrateLegacyPixels(parsed.pixels);
        }
      }
    } catch (error) {
      notify("Your saved design could not be loaded.");
    }
    history = [JSON.stringify({ elements, frames })];
    historyIndex = 0;
  }

  function validateFrame(frame) {
    if (!frame || typeof frame !== "object" || !Number.isFinite(frame.x) || !Number.isFinite(frame.y)) return null;
    const resolutionX = Number.isInteger(frame.resolutionX) && frame.resolutionX > 0 && frame.resolutionX <= MAX_RESOLUTION_SIDE ? frame.resolutionX : DEFAULT_RESOLUTION;
    const resolutionY = Number.isInteger(frame.resolutionY) && frame.resolutionY > 0 && frame.resolutionY <= MAX_RESOLUTION_SIDE ? frame.resolutionY : DEFAULT_RESOLUTION;
    if (resolutionX * resolutionY > MAX_PIXEL_COUNT) return null;
    const rawAnimationFrames = Array.isArray(frame.animationFrames) && frame.animationFrames.length
      ? frame.animationFrames.slice(0, MAX_ANIMATION_FRAMES)
      : [{ pixels: frame.pixels, vectors: frame.vectors, durationMs: frame.durationMs }];
    const animationFrames = rawAnimationFrames.map(artFrame => validateArtworkFrame(artFrame, resolutionX, resolutionY));
    const currentFrameIndex = Number.isInteger(frame.currentFrameIndex)
      ? Math.max(0, Math.min(animationFrames.length - 1, frame.currentFrameIndex))
      : 0;
    return {
      id: typeof frame.id === "string" ? frame.id : nextId(),
      name: typeof frame.name === "string" ? frame.name : "Frame",
      x: Math.max(0, frame.x),
      y: Math.max(0, frame.y),
      width: Math.max(80, Number(frame.width) || 180),
      height: Math.max(80, Number(frame.height) || 180),
      aspectLocked: frame.aspectLocked === true,
      resolutionX,
      resolutionY,
      referenceImage: typeof frame.referenceImage === "string" &&
        frame.referenceImage.length <= MAX_REFERENCE_IMAGE_LENGTH &&
        /^data:image\/(?:jpeg|png|webp);base64,/.test(frame.referenceImage)
        ? frame.referenceImage
        : null,
      referenceImageId: typeof frame.referenceImageId === "string" &&
        /^[\w-]{1,128}$/.test(frame.referenceImageId)
        ? frame.referenceImageId
        : null,
      referenceOpacity: Number.isFinite(frame.referenceOpacity) ? Math.max(0, Math.min(1, frame.referenceOpacity)) : 0.35,
      animationFrames,
      currentFrameIndex
    };
  }

  function validateArtworkFrame(artFrame, width, height) {
    const rawLayers = Array.isArray(artFrame && artFrame.layers) && artFrame.layers.length
      ? artFrame.layers.slice(0, MAX_ART_LAYERS)
      : [{ name: "Layer 1", pixels: artFrame && artFrame.pixels, vectors: artFrame && artFrame.vectors }];
    const layers = rawLayers.map(layer => validateArtLayer(layer, width, height));
    const savedLayerId = artFrame && artFrame.selectedLayerId;
    const selectedLayerId = layers.some(layer => layer.id === savedLayerId)
      ? savedLayerId
      : layers[layers.length - 1].id;
    return withArtworkAccessors({
      durationMs: Number.isInteger(artFrame && artFrame.durationMs) ? Math.max(20, Math.min(2000, artFrame.durationMs)) : 100,
      layers,
      selectedLayerId
    });
  }

  function validateArtLayer(layer, width, height) {
    const pixels = {};
    if (layer && layer.pixels && typeof layer.pixels === "object") {
      Object.entries(layer.pixels).forEach(([point, color]) => {
        if (!/^\d+,\d+$/.test(point) || typeof color !== "string" || !/^#[\da-f]{6}$/i.test(color)) return;
        const [x, y] = point.split(",").map(Number);
        if (x >= width || y >= height) return;
        pixels[point] = color;
      });
    }
    const vectors = Array.isArray(layer && layer.vectors)
      ? layer.vectors.slice(0, MAX_VECTOR_OBJECTS).map(vector => validateVector(vector, width, height)).filter(Boolean)
      : [];
    return {
      id: layer && typeof layer.id === "string" ? layer.id : nextId(),
      name: layer && typeof layer.name === "string" ? layer.name : "Layer",
      visible: !layer || layer.visible !== false,
      locked: !!(layer && layer.locked),
      pixels,
      vectors: vectors.map(vector => ({
        ...vector,
        x: Math.min(width, vector.x),
        y: Math.min(height, vector.y),
        width: Math.min(width, vector.width),
        height: Math.min(height, vector.height),
        points: vector.points.map(point => ({
          x: Math.min(width, point.x),
          y: Math.min(height, point.y)
        }))
      }))
    };
  }

  function withArtworkAccessors(artwork) {
    Object.defineProperties(artwork, {
      pixels: {
        configurable: true,
        get: () => activeArtLayer(artwork)?.pixels || {},
        set: value => { const layer = activeArtLayer(artwork); if (layer) layer.pixels = value; }
      },
      vectors: {
        configurable: true,
        get: () => activeArtLayer(artwork)?.vectors || [],
        set: value => { const layer = activeArtLayer(artwork); if (layer) layer.vectors = value; }
      }
    });
    return artwork;
  }

  function createArtLayer(name) {
    return { id: nextId(), name, visible: true, locked: false, pixels: {}, vectors: [] };
  }

  function createArtworkFrame(durationMs = 100) {
    const layer = createArtLayer("Layer 1");
    return withArtworkAccessors({ durationMs, layers: [layer], selectedLayerId: layer.id });
  }

  function activeArtLayer(artwork) {
    return artwork.layers.find(layer => layer.id === artwork.selectedLayerId) || artwork.layers[artwork.layers.length - 1];
  }

  function visibleArtLayers(artwork) {
    return artwork.layers.filter(layer => layer.visible);
  }

  function canEditActiveLayer(artwork) {
    const layer = activeArtLayer(artwork);
    return !!layer && layer.visible && !layer.locked;
  }

  function validateVector(vector, width, height) {
    if (!vector || !["rect", "ellipse", "line", "path"].includes(vector.type) ||
        ![vector.x, vector.y, vector.width, vector.height].every(Number.isFinite) ||
        typeof vector.color !== "string" || !/^#[\da-f]{6}$/i.test(vector.color)) return null;
    const points = Array.isArray(vector.points)
      ? vector.points.filter(point => point && Number.isFinite(point.x) && Number.isFinite(point.y))
          .map(point => ({ x: Math.max(0, Math.min(width, point.x)), y: Math.max(0, Math.min(height, point.y)) }))
      : [];
    if (vector.type === "path" && points.length < 2) return null;
    return {
      id: typeof vector.id === "string" ? vector.id : nextId(),
      type: vector.type,
      x: Math.max(0, Math.min(width, vector.x)),
      y: Math.max(0, Math.min(height, vector.y)),
      width: Math.max(0, Math.min(width, vector.width)),
      height: Math.max(0, Math.min(height, vector.height)),
      color: vector.color,
      strokeWidth: Number.isFinite(vector.strokeWidth) ? Math.max(0, vector.strokeWidth) : 1,
      opacity: Number.isFinite(vector.opacity) ? Math.max(0, Math.min(1, vector.opacity)) : 1,
      points
    };
  }

  function currentArtwork(frame) {
    return frame.animationFrames[frame.currentFrameIndex] || frame.animationFrames[0];
  }

  function cloneArtwork(artwork) {
    return withArtworkAccessors({
      durationMs: artwork.durationMs,
      selectedLayerId: artwork.selectedLayerId,
      layers: artwork.layers.map(layer => ({
        ...layer,
        pixels: { ...layer.pixels },
        vectors: layer.vectors.map(vector => ({ ...vector, points: vector.points.map(point => ({ ...point })) }))
      }))
    });
  }

  function migrateLegacyPixels(legacyPixels) {
    if (legacyPixels.length !== 64 * 128 || !legacyPixels.some(color => typeof color === "string")) return;
    const frame = {
      id: nextId(), name: "Frame 1", x: 0, y: 0,
      width: screen.clientWidth, height: screen.clientHeight,
      resolutionX: 256, resolutionY: 512,
      animationFrames: [createArtworkFrame()], currentFrameIndex: 0
    };
    legacyPixels.forEach((color, index) => {
      if (typeof color !== "string" || !/^#[\da-f]{6}$/i.test(color)) return;
      const sourceX = index % 64;
      const sourceY = Math.floor(index / 64);
      for (let dy = 0; dy < 4; dy++) {
        for (let dx = 0; dx < 4; dx++) currentArtwork(frame).pixels[`${sourceX * 4 + dx},${sourceY * 4 + dy}`] = color;
      }
    });
    frames.push(frame);
    selectedFrameId = frame.id;
    historyIndex = 0;
  }

  function notify(message) {
    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("show"), 2100);
  }

  function nextId() { return `element-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`; }

  function addElement(type, x, y) {
    const config = defaults[type];
    if (!config) return;
    const offset = elements.length * 12;
    const item = { id: nextId(), type, x: x === undefined ? 25 + offset % 85 : x, y: y === undefined ? 75 + offset % 150 : y, ...config, bold: type === "button", align: "left" };
    elements.push(item);
    selectedId = item.id;
    selectedFrameId = null;
    snapshot();
    render();
  }

  function clearSelectedPixels() {
    const frame = selectedFrame();
    if (!frame || !pixelSelection.size) return false;
    const artwork = currentArtwork(frame);
    if (!canEditActiveLayer(artwork)) {
      notify("Show and unlock the selected layer before deleting selected pixels.");
      return false;
    }
    const layer = activeArtLayer(artwork);
    let changed = false;
    Object.keys(layer.pixels).forEach(key => {
      const [x, y] = key.split(",").map(Number);
      if (!selectionContains(pixelSelection, x, y)) return;
      delete layer.pixels[key];
      changed = true;
    });
    if (!changed) return false;
    snapshot();
    render();
    return true;
  }

  function copySelectedPixels() {
    const frame = selectedFrame();
    if (!frame || !pixelSelection.size) return false;
    const artwork = currentArtwork(frame);
    const layer = activeArtLayer(artwork);
    const bounds = selectionBounds(pixelSelection);
    if (!bounds) return false;
    const rows = new Map();
    pixelSelection.forEach((intervals, y) => {
      rows.set(y - bounds.top, intervals.map(([left, right]) => [left - bounds.left, right - bounds.left]));
    });
    const pixels = {};
    Object.entries(layer.pixels).forEach(([key, color]) => {
      const [x, y] = key.split(",").map(Number);
      if (selectionContains(pixelSelection, x, y)) pixels[`${x - bounds.left},${y - bounds.top}`] = color;
    });
    pixelClipboard = { rows, pixels };
    syncSelectionActions();
    notify("Selected pixels copied. Draw a destination selection, then paste.");
    return true;
  }

  function cutSelectedPixels() {
    if (copySelectedPixels()) clearSelectedPixels();
  }

  function pasteSelectedPixels() {
    const frame = selectedFrame();
    const destination = selectionBounds(pixelSelection);
    if (!frame || !pixelClipboard || !destination) {
      notify("Select a destination area before pasting pixels.");
      return;
    }
    const artwork = currentArtwork(frame);
    if (!canEditActiveLayer(artwork)) {
      notify("Show and unlock the selected layer before pasting pixels.");
      return;
    }
    const pastedSelection = new Map();
    pixelClipboard.rows.forEach((intervals, relativeY) => {
      const y = destination.top + relativeY;
      if (y < 0 || y >= frame.resolutionY) return;
      const clipped = intervals
        .map(([left, right]) => [Math.max(0, destination.left + left), Math.min(frame.resolutionX, destination.left + right)])
        .filter(([left, right]) => left < right);
      if (clipped.length) pastedSelection.set(y, clipped);
    });
    const layer = activeArtLayer(artwork);
    let changed = false;
    Object.entries(pixelClipboard.pixels).forEach(([key, color]) => {
      const [relativeX, relativeY] = key.split(",").map(Number);
      const x = destination.left + relativeX;
      const y = destination.top + relativeY;
      if (x < 0 || y < 0 || x >= frame.resolutionX || y >= frame.resolutionY) return;
      if (layer.pixels[`${x},${y}`] === color) return;
      layer.pixels[`${x},${y}`] = color;
      changed = true;
    });
    pixelSelection = pastedSelection;
    selectedVectorId = null;
    if (changed) {
      snapshot();
      render();
    } else {
      renderArtEditorCanvas();
    }
    notify("Pixels pasted at the destination selection.");
  }

  function createFrame() {
    let number = frames.length + 1;
    while (frames.some(frame => frame.name === `Frame ${number}`)) number++;
    const size = Math.min(190, screen.clientWidth - 24, screen.clientHeight - 24);
    const frame = {
      id: nextId(),
      name: `Frame ${number}`,
      x: Math.round((screen.clientWidth - size) / 2),
      y: Math.round(screen.clientHeight * 0.14),
      width: size,
      height: size,
      aspectLocked: false,
      resolutionX: DEFAULT_RESOLUTION,
      resolutionY: DEFAULT_RESOLUTION,
      referenceImage: null,
      referenceImageId: null,
      referenceOpacity: 0.35,
      animationFrames: [createArtworkFrame()],
      currentFrameIndex: 0
    };
    frames.push(frame);
    selectedFrameId = frame.id;
    selectedId = null;
    activeTab = "pixels";
    snapshot();
    setPaintTool("brush");
  }

  function selectedFrame() { return frames.find(frame => frame.id === selectedFrameId); }

  function selectedElement() { return elements.find(item => item.id === selectedId); }

  function renderElement(item) {
    const node = document.createElement("div");
    node.className = `screen-element element-${item.type}${item.id === selectedId ? " selected" : ""}`;
    node.dataset.id = item.id;
    node.style.left = `${item.x}px`;
    node.style.top = `${item.y}px`;
    node.style.width = `${item.width}px`;
    node.style.height = `${item.height}px`;
    node.style.color = item.type === "button" || item.type === "avatar" || item.type === "icon" ? (item.type === "button" ? "#ffffff" : item.color) : item.color;
    if (["button", "container", "image", "avatar"].includes(item.type)) node.style.backgroundColor = item.color;
    if (item.type === "divider") node.style.backgroundColor = item.color;
    if (item.type === "text" || item.type === "button" || item.type === "input" || item.type === "icon" || item.type === "avatar" || item.type === "row" || item.type === "column") node.style.fontSize = `${item.fontSize || 12}px`;
    if (item.type === "text") {
      node.style.fontWeight = item.bold ? "700" : "400";
      node.style.textAlign = item.align || "left";
    }
    const content = document.createElement("span");
    content.className = "element-content";
    if (item.type === "input") content.textContent = item.label;
    else if (item.type === "image") content.textContent = "▧";
    else if (item.type === "button") content.textContent = item.label;
    else if (item.type === "container" || item.type === "divider") content.textContent = "";
    else content.textContent = item.label;
    node.appendChild(content);
    node.addEventListener("pointerdown", beginDrag);
    node.addEventListener("click", event => { event.stopPropagation(); select(item.id); });
    return node;
  }

  function render() {
    screen.querySelectorAll(".screen-element").forEach(node => node.remove());
    elements.forEach(item => screen.appendChild(renderElement(item)));
    renderFrames();
    emptyState.classList.toggle("hidden", elements.length > 0 || frames.length > 0);
    layerCount.textContent = elements.length + frames.length;
    renderLayers();
    renderProperties();
    const frame = selectedFrame();
    selectionStatus.textContent = paintMode && frame
      ? `${activeTool === "marquee" ? "Marquee select" : activeTool === "eraser" ? "Eraser" : "Brush"} · ${frame.resolutionX} × ${frame.resolutionY} px`
      : frame ? `${frame.name} · ${frame.width} × ${frame.height}` 
      : selectedElement() ? `${friendly[selectedElement().type]} selected` : "No selection";
    if (paintMode && frame) {
      renderArtEditorCanvas();
      renderAnimationTimeline();
    }
  }

  function renderFrames() {
    frameLayer.replaceChildren();
    frames.forEach(frame => {
      const selected = frame.id === selectedFrameId;
      const node = document.createElement("div");
      node.className = `art-frame${selected ? " selected" : ""}${paintMode && selected ? " drawing" : ""}`;
      node.dataset.frameId = frame.id;
      node.style.left = `${frame.x}px`;
      node.style.top = `${frame.y}px`;
      node.style.width = `${frame.width}px`;
      node.style.height = `${frame.height}px`;
      const canvas = document.createElement("canvas");
      canvas.className = "frame-canvas";
      canvas.width = frame.resolutionX;
      canvas.height = frame.resolutionY;
      canvas.dataset.frameId = frame.id;
      canvas.style.backgroundImage = gridVisible && zoom >= 2.5 ? "linear-gradient(to right, #2926351c 0.5px, transparent 0.5px), linear-gradient(to bottom, #2926351c 0.5px, transparent 0.5px)" : "none";
      canvas.style.backgroundSize = `${100 / frame.resolutionX}% ${100 / frame.resolutionY}%`;
      const context = canvas.getContext("2d");
      context.imageSmoothingEnabled = false;
      drawArtwork(context, frame, currentArtwork(frame));
      node.appendChild(canvas);
      const caption = document.createElement("span");
      caption.className = "frame-caption";
      caption.textContent = `${frame.name} · ${frame.resolutionX} × ${frame.resolutionY}`;
      node.appendChild(caption);
      if (selected && !paintMode) {
        const handle = document.createElement("span");
        handle.className = "frame-resize-handle";
        handle.setAttribute("aria-label", "Resize drawing frame");
        node.appendChild(handle);
      }
      node.addEventListener("pointerdown", beginFrameTransform);
      frameLayer.appendChild(node);
    });
    document.getElementById("emptyFrames").classList.toggle("hidden", frames.length > 0);
    document.getElementById("framePaintControls").classList.toggle("hidden", !selectedFrame());
    document.getElementById("noFrameSelected").classList.toggle("hidden", !!selectedFrame());
    renderFrameList();
    const active = selectedFrame();
    if (active) {
      document.getElementById("activeFrameName").textContent = active.name;
      document.getElementById("pixelDimensions").textContent = `${active.resolutionX} × ${active.resolutionY} px`;
      document.getElementById("frameResolutionWidth").value = active.resolutionX;
      document.getElementById("frameResolutionHeight").value = active.resolutionY;
    }
  }

  function renderFrameList() {
    const list = document.getElementById("frameList");
    list.replaceChildren();
    frames.forEach(frame => {
      const row = document.createElement("div");
      row.className = "frame-list-row";
      const button = document.createElement("button");
      button.className = `frame-list-item${frame.id === selectedFrameId ? " selected" : ""}`;
      button.type = "button";
      const icon = document.createElement("span");
      icon.className = "frame-list-icon";
      icon.textContent = "▧";
      const title = document.createElement("span");
      title.className = "frame-list-title";
      title.textContent = frame.name;
      const resolution = document.createElement("small");
      resolution.textContent = `${frame.resolutionX}×${frame.resolutionY} · ${frame.animationFrames.length}f`;
      button.append(icon, title, resolution);
      button.addEventListener("click", () => selectFrame(frame.id));
      const remove = document.createElement("button");
      remove.className = "frame-list-delete";
      remove.type = "button";
      remove.textContent = "×";
      remove.title = `Delete ${frame.name} canvas`;
      remove.setAttribute("aria-label", `Delete ${frame.name} canvas`);
      remove.addEventListener("click", () => deleteDrawingFrame(frame.id));
      row.append(button, remove);
      list.appendChild(row);
    });
  }

  function openArtEditor() {
    const frame = selectedFrame();
    if (!frame) {
      activeTab = "frames";
      setEditorMode("select");
      notify("Add or select a drawing frame first.");
      return;
    }
    const wasOpen = !document.getElementById("artEditor").classList.contains("hidden");
    paintMode = true;
    activeTab = "pixels";
    selectedId = null;
    document.getElementById("artEditor").classList.remove("hidden");
    if (!wasOpen) fitArtCanvas();
    syncWorkspaceMode();
    render();
    syncEditorTools();
  }

  function closeArtEditor() {
    if (painting) endPaint();
    stopPlayback();
    paintMode = false;
    document.getElementById("artEditor").classList.add("hidden");
    syncWorkspaceMode();
    render();
  }

  function fitArtCanvas() {
    const frame = selectedFrame();
    if (!frame) return;
    const viewport = document.getElementById("artViewport");
    const availableWidth = Math.max(100, viewport.clientWidth - 120);
    const availableHeight = Math.max(100, viewport.clientHeight - 120);
    artZoom = Math.min(4, availableWidth / frame.resolutionX, availableHeight / frame.resolutionY);
    artZoom = Math.max(0.05, artZoom);
  }

  function setArtZoom(value) {
    artZoom = Math.max(0.05, Math.min(16, value));
    renderArtEditorCanvas();
  }

  function zoomArtWithWheel(event) {
    const frame = selectedFrame();
    if (!paintMode || !frame || event.deltaY === 0) return;
    event.preventDefault();
    const viewport = document.getElementById("artViewport");
    const wheelDelta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientHeight : 1);
    if (event.shiftKey && ["brush", "eraser"].includes(activeTool)) {
      brushSizeWheelDelta += wheelDelta;
      const steps = Math.trunc(brushSizeWheelDelta / 100);
      if (!steps) return;
      const previousSize = brushSize;
      brushSize = Math.max(1, Math.min(MAX_BRUSH_SIZE, brushSize - steps));
      brushSizeWheelDelta = brushSize === previousSize ? 0 : brushSizeWheelDelta - steps * 100;
      syncEditorTools();
      return;
    }
    const oldBounds = artCanvas.getBoundingClientRect();
    const pointX = (event.clientX - oldBounds.left) / oldBounds.width * frame.resolutionX;
    const pointY = (event.clientY - oldBounds.top) / oldBounds.height * frame.resolutionY;
    const nextZoom = Math.max(0.05, Math.min(16, artZoom * Math.exp(-wheelDelta * 0.0015)));
    if (nextZoom === artZoom) return;
    artZoom = nextZoom;
    renderArtEditorCanvas();
    const newBounds = artCanvas.getBoundingClientRect();
    viewport.scrollLeft += newBounds.left + pointX * newBounds.width / frame.resolutionX - event.clientX;
    viewport.scrollTop += newBounds.top + pointY * newBounds.height / frame.resolutionY - event.clientY;
  }

  function drawArtwork(context, frame, artwork) {
    visibleArtLayers(artwork).forEach(layer => {
      Object.entries(layer.pixels).forEach(([point, color]) => {
        const [x, y] = point.split(",").map(Number);
        if (x >= frame.resolutionX || y >= frame.resolutionY) return;
        context.fillStyle = color;
        context.fillRect(x, y, 1, 1);
      });
      layer.vectors.forEach(vector => drawVector(context, vector));
    });
  }

  function drawVector(context, vector) {
    context.save();
    context.globalAlpha = vector.opacity === undefined ? 1 : vector.opacity;
    context.fillStyle = vector.color;
    context.strokeStyle = vector.color;
    context.lineWidth = Math.max(1, vector.strokeWidth || 1);
    context.lineCap = "round";
    context.lineJoin = "round";
    if (vector.type === "rect") context.fillRect(vector.x, vector.y, vector.width, vector.height);
    else if (vector.type === "ellipse") {
      context.beginPath();
      context.ellipse(vector.x + vector.width / 2, vector.y + vector.height / 2, vector.width / 2, vector.height / 2, 0, 0, Math.PI * 2);
      context.fill();
    } else if (vector.type === "line" && vector.points.length >= 2) {
      context.beginPath();
      context.moveTo(vector.points[0].x, vector.points[0].y);
      context.lineTo(vector.points[1].x, vector.points[1].y);
      context.stroke();
    } else if (vector.type === "path" && vector.points.length >= 2) {
      context.beginPath();
      context.moveTo(vector.points[0].x, vector.points[0].y);
      vector.points.slice(1).forEach(point => context.lineTo(point.x, point.y));
      context.stroke();
    }
    context.restore();
  }

  function renderArtEditorCanvas() {
    const frame = selectedFrame();
    if (!frame) return;
    if (artCanvas.width !== frame.resolutionX) artCanvas.width = frame.resolutionX;
    if (artCanvas.height !== frame.resolutionY) artCanvas.height = frame.resolutionY;
    artCanvas.dataset.frameId = frame.id;
    artContext.clearRect(0, 0, frame.resolutionX, frame.resolutionY);
    artContext.imageSmoothingEnabled = false;
    const artwork = currentArtwork(frame);
    drawArtwork(artContext, frame, artwork);
    if (vectorDraft) drawVector(artContext, vectorDraft);
    const referenceImage = document.getElementById("traceReferenceImage");
    const referenceSource = getReferenceImageSource(frame);
    const hasReferenceImage = !!(frame.referenceImage || frame.referenceImageId);
    if (referenceSource) {
      if (referenceImage.src !== referenceSource) referenceImage.src = referenceSource;
      referenceImage.style.opacity = frame.referenceOpacity;
      referenceImage.classList.remove("hidden");
    } else {
      referenceImage.removeAttribute("src");
      referenceImage.classList.toggle("hidden", !hasReferenceImage);
    }
    document.getElementById("traceImageOpacity").value = Math.round(frame.referenceOpacity * 100);
    document.getElementById("traceImageOpacityValue").textContent = `${Math.round(frame.referenceOpacity * 100)}%`;
    document.getElementById("removeTraceImage").disabled = !hasReferenceImage;
    document.getElementById("traceImageSettings").classList.toggle("hidden", !hasReferenceImage);
    const width = frame.resolutionX * artZoom;
    const height = frame.resolutionY * artZoom;
    const wrap = document.getElementById("artCanvasWrap");
    wrap.style.width = `${width}px`;
    wrap.style.height = `${height}px`;
    artCanvas.style.width = `${width}px`;
    artCanvas.style.height = `${height}px`;
    const pixelGrid = document.getElementById("artPixelGrid");
    pixelGrid.style.display = gridVisible && artZoom >= 3 ? "block" : "none";
    pixelGrid.style.backgroundSize = `${artZoom}px ${artZoom}px`;
    document.getElementById("editorFrameName").textContent = frame.name;
    document.getElementById("editorResolutionWidth").value = frame.resolutionX;
    document.getElementById("editorResolutionHeight").value = frame.resolutionY;
    document.getElementById("editorZoomValue").textContent = `${Math.round(artZoom * 100)}%`;
    document.getElementById("editorPixelCount").textContent = paintedPixelCount(frame);
    renderVectorOverlay(frame, artwork);
    renderPixelSelection(frame);
    renderArtLayers(artwork);
    renderBrushCursor(lastBrushCursorPoint);
  }

  function renderVectorOverlay(frame, artwork) {
    const overlay = document.getElementById("artVectorOverlay");
    overlay.setAttribute("viewBox", `0 0 ${frame.resolutionX} ${frame.resolutionY}`);
    overlay.setAttribute("width", frame.resolutionX);
    overlay.setAttribute("height", frame.resolutionY);
    const vector = visibleArtLayers(artwork).flatMap(layer => layer.vectors)
      .find(item => item.id === selectedVectorId);
    const vectors = [];
    if (vector) {
      if (vector.type === "rect") vectors.push(`<rect class="vector-selected" x="${vector.x}" y="${vector.y}" width="${vector.width}" height="${vector.height}"/>`);
      else if (vector.type === "ellipse") vectors.push(`<ellipse class="vector-selected" cx="${vector.x + vector.width / 2}" cy="${vector.y + vector.height / 2}" rx="${vector.width / 2}" ry="${vector.height / 2}"/>`);
      else vectors.push(`<rect class="vector-selected" x="${vector.x}" y="${vector.y}" width="${vector.width}" height="${vector.height}"/>`);
    }
    if (vectorDraft) {
      if (vectorDraft.type === "rect") vectors.push(`<rect x="${vectorDraft.x}" y="${vectorDraft.y}" width="${vectorDraft.width}" height="${vectorDraft.height}" fill="${vectorDraft.color}" opacity=".72"/>`);
      else if (vectorDraft.type === "ellipse") vectors.push(`<ellipse cx="${vectorDraft.x + vectorDraft.width / 2}" cy="${vectorDraft.y + vectorDraft.height / 2}" rx="${vectorDraft.width / 2}" ry="${vectorDraft.height / 2}" fill="${vectorDraft.color}" opacity=".72"/>`);
      else vectors.push(`<polyline points="${vectorDraft.points.map(point => `${point.x},${point.y}`).join(" ")}" fill="none" stroke="${vectorDraft.color}" stroke-width="${vectorDraft.strokeWidth}" stroke-linecap="round" stroke-linejoin="round"/>`);
    }
    overlay.innerHTML = vectors.join("");
  }

  function clonePixelSelection(selection) {
    return new Map(Array.from(selection, ([y, intervals]) => [y, intervals.map(interval => interval.slice())]));
  }

  function selectionContains(selection, x, y) {
    const intervals = selection.get(y);
    return !!intervals && intervals.some(([left, right]) => x >= left && x < right);
  }

  function selectionBounds(selection) {
    let left = Infinity;
    let right = -Infinity;
    let top = Infinity;
    let bottom = -Infinity;
    selection.forEach((intervals, y) => {
      if (!intervals.length) return;
      top = Math.min(top, y);
      bottom = Math.max(bottom, y + 1);
      intervals.forEach(([start, end]) => {
        left = Math.min(left, start);
        right = Math.max(right, end);
      });
    });
    return Number.isFinite(left) ? { left, right, top, bottom } : null;
  }

  function subtractIntervals(intervals, start, end) {
    const result = [];
    intervals.forEach(([left, right]) => {
      if (end <= left || start >= right) {
        result.push([left, right]);
        return;
      }
      if (left < start) result.push([left, start]);
      if (right > end) result.push([end, right]);
    });
    return result;
  }

  function applySelectionRectangle(source, rectangle, mode) {
    const result = mode === "new" ? new Map() : clonePixelSelection(source);
    for (let y = rectangle.top; y < rectangle.bottom; y++) {
      const current = result.get(y) || [];
      if (mode === "remove") {
        const remaining = subtractIntervals(current, rectangle.left, rectangle.right);
        if (remaining.length) result.set(y, remaining);
        else result.delete(y);
      } else {
        const merged = current.concat([[rectangle.left, rectangle.right]])
          .sort((a, b) => a[0] - b[0])
          .reduce((intervals, interval) => {
            const previous = intervals[intervals.length - 1];
            if (previous && interval[0] <= previous[1]) previous[1] = Math.max(previous[1], interval[1]);
            else intervals.push(interval.slice());
            return intervals;
          }, []);
        result.set(y, merged);
      }
    }
    return result;
  }

  function uncoveredIntervals(intervals, covered) {
    const uncovered = [];
    intervals.forEach(([start, end]) => {
      let cursor = start;
      covered.forEach(([left, right]) => {
        if (right <= cursor || left >= end) return;
        if (left > cursor) uncovered.push([cursor, Math.min(left, end)]);
        cursor = Math.max(cursor, right);
      });
      if (cursor < end) uncovered.push([cursor, end]);
    });
    return uncovered;
  }

  function renderPixelSelection(frame) {
    const overlay = document.getElementById("artSelectionOverlay");
    overlay.setAttribute("viewBox", `0 0 ${frame.resolutionX} ${frame.resolutionY}`);
    overlay.setAttribute("width", frame.resolutionX);
    overlay.setAttribute("height", frame.resolutionY);
    const fills = [];
    const edges = [];
    pixelSelection.forEach((intervals, y) => {
      const previous = pixelSelection.get(y - 1) || [];
      const next = pixelSelection.get(y + 1) || [];
      intervals.forEach(([left, right]) => {
        fills.push(`<rect class="selection-fill" x="${left}" y="${y}" width="${right - left}" height="1"/>`);
        edges.push(`M${left},${y}V${y + 1} M${right},${y}V${y + 1}`);
      });
      uncoveredIntervals(intervals, previous).forEach(([left, right]) => edges.push(`M${left},${y}H${right}`));
      uncoveredIntervals(intervals, next).forEach(([left, right]) => edges.push(`M${left},${y + 1}H${right}`));
    });
    const preview = selectionGesture && selectionGesture.kind === "marquee" && selectionGesture.rectangle
      ? `<rect class="selection-preview" x="${selectionGesture.rectangle.left}" y="${selectionGesture.rectangle.top}" width="${selectionGesture.rectangle.right - selectionGesture.rectangle.left}" height="${selectionGesture.rectangle.bottom - selectionGesture.rectangle.top}"/>`
      : "";
    overlay.innerHTML = `${fills.join("")}${edges.length ? `<path class="selection-edge" d="${edges.join(" ")}"/>` : ""}${preview}`;
    syncSelectionActions();
  }

  function syncSelectionActions() {
    const hasSelection = pixelSelection.size > 0;
    document.getElementById("deleteMarqueePixels").disabled = !hasSelection;
    document.getElementById("cutMarqueePixels").disabled = !hasSelection;
    document.getElementById("copyMarqueePixels").disabled = !hasSelection;
    document.getElementById("pasteMarqueePixels").disabled = !hasSelection || !pixelClipboard;
  }

  function clearPixelSelection(render = true) {
    pixelSelection = new Map();
    selectionGesture = null;
    if (render && paintMode && selectedFrame()) renderArtEditorCanvas();
  }

  function selectionRectangle(start, end) {
    return {
      left: Math.min(start.x, end.x),
      top: Math.min(start.y, end.y),
      right: Math.max(start.x, end.x) + 1,
      bottom: Math.max(start.y, end.y) + 1
    };
  }

  function beginMarqueeGesture(event, frame) {
    const point = paintPoint(event, artCanvas, frame);
    const mode = event.ctrlKey || event.metaKey ? "remove" : event.shiftKey ? "add" : selectionMode;
    const artwork = currentArtwork(frame);
    if (mode === "new" && selectionContains(pixelSelection, point.x, point.y)) {
      if (!canEditActiveLayer(artwork)) {
        notify("Show and unlock the selected layer before moving its selection.");
        return;
      }
      const layer = activeArtLayer(artwork);
      selectionGesture = {
        kind: "move",
        start: point,
        originalSelection: clonePixelSelection(pixelSelection),
        originalPixels: { ...layer.pixels },
        layer
      };
    } else {
      selectionGesture = {
        kind: "marquee",
        start: point,
        mode,
        originalSelection: clonePixelSelection(pixelSelection),
        rectangle: selectionRectangle(point, point)
      };
      pixelSelection = applySelectionRectangle(selectionGesture.originalSelection, selectionGesture.rectangle, mode);
    }
    selectedVectorId = null;
    painting = true;
    strokeChanged = false;
    paintingFrameId = frame.id;
    event.currentTarget.setPointerCapture(event.pointerId);
    window.addEventListener("pointerup", endPaint);
    window.addEventListener("pointercancel", endPaint);
    renderArtEditorCanvas();
  }

  function moveMarqueeGesture(event, frame) {
    const point = paintPoint(event, artCanvas, frame);
    if (selectionGesture.kind === "marquee") {
      selectionGesture.rectangle = selectionRectangle(selectionGesture.start, point);
      pixelSelection = applySelectionRectangle(
        selectionGesture.originalSelection,
        selectionGesture.rectangle,
        selectionGesture.mode
      );
      renderArtEditorCanvas();
      return;
    }
    const bounds = selectionBounds(selectionGesture.originalSelection);
    if (!bounds) return;
    const dx = Math.max(-bounds.left, Math.min(frame.resolutionX - bounds.right, point.x - selectionGesture.start.x));
    const dy = Math.max(-bounds.top, Math.min(frame.resolutionY - bounds.bottom, point.y - selectionGesture.start.y));
    const movedPixels = { ...selectionGesture.originalPixels };
    const moved = [];
    Object.entries(selectionGesture.originalPixels).forEach(([key, color]) => {
      const [x, y] = key.split(",").map(Number);
      if (!selectionContains(selectionGesture.originalSelection, x, y)) return;
      delete movedPixels[key];
      moved.push([x + dx, y + dy, color]);
    });
    moved.forEach(([x, y, color]) => { movedPixels[`${x},${y}`] = color; });
    const unchanged = Object.keys(movedPixels).length === Object.keys(selectionGesture.originalPixels).length &&
      Object.entries(movedPixels).every(([key, color]) => selectionGesture.originalPixels[key] === color);
    selectionGesture.layer.pixels = movedPixels;
    selectionGesture.contentChanged = !unchanged;
    pixelSelection = new Map();
    selectionGesture.originalSelection.forEach((intervals, y) => {
      pixelSelection.set(y + dy, intervals.map(([left, right]) => [left + dx, right + dx]));
    });
    renderArtEditorCanvas();
  }

  function getReferenceImageSource(frame) {
    if (frame.referenceImage) return frame.referenceImage;
    const id = frame.referenceImageId;
    if (!id) return null;
    const cachedUrl = referenceImageUrls.get(id);
    if (cachedUrl || loadingReferenceImages.has(id) || missingReferenceImages.has(id)) return cachedUrl || null;
    loadingReferenceImages.add(id);
    readReferenceImage(id).then(image => {
      if (!(image instanceof Blob)) {
        missingReferenceImages.add(id);
        notify("This saved tracing image is missing. Upload it again to continue tracing.");
        return;
      }
      const url = URL.createObjectURL(image);
      referenceImageUrls.set(id, url);
      if (selectedFrame() && selectedFrame().id === frame.id && paintMode) renderArtEditorCanvas();
    }).catch(error => {
      missingReferenceImages.add(id);
      notify(`Could not load the saved tracing image: ${error.message}`);
    }).finally(() => loadingReferenceImages.delete(id));
    return null;
  }

  function renderArtLayers(artwork) {
    const list = document.getElementById("artLayerList");
    const selected = activeArtLayer(artwork);
    list.replaceChildren();
    artwork.layers.slice().reverse().forEach(layer => {
      const row = document.createElement("div");
      row.className = `art-layer-row${layer.id === artwork.selectedLayerId ? " active" : ""}${layer.locked ? " locked" : ""}${!layer.visible ? " hidden-layer" : ""}`;
      const select = document.createElement("button");
      select.className = "art-layer-select";
      select.textContent = layer.name;
      select.title = layer.name;
      select.addEventListener("click", () => {
        artwork.selectedLayerId = layer.id;
        selectedVectorId = null;
        persist();
        renderArtEditorCanvas();
      });
      const visibility = document.createElement("button");
      visibility.className = "art-layer-toggle";
      visibility.textContent = layer.visible ? "◉" : "○";
      visibility.title = layer.visible ? "Hide layer" : "Show layer";
      visibility.setAttribute("aria-label", visibility.title);
      visibility.addEventListener("click", () => {
        layer.visible = !layer.visible;
        if (!layer.visible) selectedVectorId = null;
        snapshot();
        render();
      });
      const lock = document.createElement("button");
      lock.className = "art-layer-toggle";
      lock.textContent = layer.locked ? "▣" : "▢";
      lock.title = layer.locked ? "Unlock layer" : "Lock layer";
      lock.setAttribute("aria-label", lock.title);
      lock.addEventListener("click", () => {
        layer.locked = !layer.locked;
        snapshot();
        render();
      });
      const remove = document.createElement("button");
      remove.className = "art-layer-toggle art-layer-delete";
      remove.textContent = "×";
      remove.title = `Delete ${layer.name}`;
      remove.setAttribute("aria-label", `Delete ${layer.name}`);
      remove.disabled = artwork.layers.length <= 1;
      remove.addEventListener("click", () => deleteArtLayerById(layer.id));
      row.append(select, visibility, lock, remove);
      list.appendChild(row);
    });
    document.getElementById("artLayerCount").textContent = String(artwork.layers.length);
    document.getElementById("addArtLayer").disabled = artwork.layers.length >= MAX_ART_LAYERS;
    document.getElementById("moveArtLayerUp").disabled = artwork.layers.indexOf(selected) >= artwork.layers.length - 1;
    document.getElementById("moveArtLayerDown").disabled = artwork.layers.indexOf(selected) <= 0;
    document.getElementById("deleteArtLayer").disabled = artwork.layers.length <= 1;
  }

  function addArtLayer() {
    const frame = selectedFrame();
    if (!frame) return;
    const artwork = currentArtwork(frame);
    if (artwork.layers.length >= MAX_ART_LAYERS) {
      notify(`A drawing frame can contain at most ${MAX_ART_LAYERS} layers.`);
      return;
    }
    const layer = createArtLayer(`Layer ${artwork.layers.length + 1}`);
    const activeIndex = artwork.layers.indexOf(activeArtLayer(artwork));
    artwork.layers.splice(activeIndex + 1, 0, layer);
    artwork.selectedLayerId = layer.id;
    selectedVectorId = null;
    snapshot();
    render();
  }

  function moveArtLayer(direction) {
    const frame = selectedFrame();
    if (!frame) return;
    const artwork = currentArtwork(frame);
    const index = artwork.layers.indexOf(activeArtLayer(artwork));
    const nextIndex = index + direction;
    if (index < 0 || nextIndex < 0 || nextIndex >= artwork.layers.length) return;
    [artwork.layers[index], artwork.layers[nextIndex]] = [artwork.layers[nextIndex], artwork.layers[index]];
    snapshot();
    render();
  }

  function deleteArtLayer() {
    deleteArtLayerById();
  }

  function deleteArtLayerById(layerId) {
    const frame = selectedFrame();
    if (!frame) return;
    const artwork = currentArtwork(frame);
    if (artwork.layers.length <= 1) return;
    const index = artwork.layers.findIndex(layer => layer.id === (layerId || artwork.selectedLayerId));
    if (index < 0) return;
    const wasSelected = artwork.layers[index].id === artwork.selectedLayerId;
    artwork.layers.splice(index, 1);
    if (wasSelected) {
      artwork.selectedLayerId = artwork.layers[Math.min(index, artwork.layers.length - 1)].id;
      selectedVectorId = null;
    }
    snapshot();
    render();
  }

  function renderAnimationTimeline() {
    const frame = selectedFrame();
    if (!frame) return;
    const timeline = document.getElementById("timelineFrames");
    timeline.replaceChildren();
    frame.animationFrames.forEach((artwork, index) => {
      const button = document.createElement("button");
      button.className = `timeline-frame${index === frame.currentFrameIndex ? " active" : ""}`;
      button.setAttribute("aria-label", `Animation frame ${index + 1}, ${artwork.durationMs} milliseconds`);
      const canvas = document.createElement("canvas");
      canvas.width = 48;
      canvas.height = 48;
      const context = canvas.getContext("2d");
      context.fillStyle = "#fbfafc";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.save();
      context.scale(canvas.width / frame.resolutionX, canvas.height / frame.resolutionY);
      drawArtwork(context, frame, artwork);
      context.restore();
      const label = document.createElement("span");
      label.textContent = `${String(index + 1).padStart(2, "0")} · ${artwork.durationMs}ms`;
      button.append(canvas, label);
      button.addEventListener("click", () => selectAnimationFrame(index));
      timeline.appendChild(button);
    });
    document.getElementById("timelineFrameCount").textContent = `${frame.animationFrames.length} frame${frame.animationFrames.length === 1 ? "" : "s"}`;
    document.getElementById("frameDuration").value = currentArtwork(frame).durationMs;
    document.getElementById("deleteAnimationFrame").disabled = frame.animationFrames.length <= 1;
    document.getElementById("copyAnimationFrame").disabled = !frame;
    document.getElementById("pasteAnimationFrame").disabled = !animationClipboard || frame.animationFrames.length >= MAX_ANIMATION_FRAMES;
    document.getElementById("addAnimationFrame").disabled = frame.animationFrames.length >= MAX_ANIMATION_FRAMES;
    document.getElementById("duplicateAnimationFrame").disabled = frame.animationFrames.length >= MAX_ANIMATION_FRAMES;
    document.getElementById("generateTween").disabled = frame.currentFrameIndex >= frame.animationFrames.length - 1 ||
      frame.animationFrames.length >= MAX_ANIMATION_FRAMES;
    document.getElementById("togglePlayback").textContent = playing ? "■ Stop" : "▶ Play";
    document.getElementById("downloadGif").disabled = frame.animationFrames.length < 2;
  }

  function selectAnimationFrame(index, persistSelection = true) {
    const frame = selectedFrame();
    if (!frame || index < 0 || index >= frame.animationFrames.length) return;
    if (playing) stopPlayback();
    frame.currentFrameIndex = index;
    selectedVectorId = null;
    vectorDraft = null;
    renderArtEditorCanvas();
    renderFrames();
    renderAnimationTimeline();
    if (persistSelection) persist();
  }

  function paintedPixelCount(frame) {
    const count = Object.keys(compositeArtwork(currentArtwork(frame)).pixels).length;
    return `${count.toLocaleString()} painted pixel${count === 1 ? "" : "s"}`;
  }

  function syncEditorTools() {
    document.getElementById("brushMode").classList.toggle("active", activeTool === "brush");
    document.getElementById("eraserMode").classList.toggle("active", activeTool === "eraser");
    document.getElementById("editorBrushMode").classList.toggle("active", activeTool === "brush");
    document.getElementById("editorEraserMode").classList.toggle("active", activeTool === "eraser");
    document.getElementById("editorPickerMode").classList.toggle("active", activeTool === "picker");
    document.getElementById("marqueeTool").classList.toggle("active", activeTool === "marquee");
    document.getElementById("vectorSelectTool").classList.toggle("active", activeTool === "vectorSelect");
    document.getElementById("moveArtworkTool").classList.toggle("active", activeTool === "moveArtwork");
    document.querySelectorAll("[data-vector-tool]").forEach(button => button.classList.toggle("active", button.dataset.vectorTool === activeTool));
    document.getElementById("brushMode").setAttribute("aria-pressed", String(activeTool === "brush"));
    document.getElementById("eraserMode").setAttribute("aria-pressed", String(activeTool === "eraser"));
    document.getElementById("editorBrushMode").setAttribute("aria-pressed", String(activeTool === "brush"));
    document.getElementById("editorEraserMode").setAttribute("aria-pressed", String(activeTool === "eraser"));
    document.getElementById("editorPickerMode").setAttribute("aria-pressed", String(activeTool === "picker"));
    document.getElementById("brushSize").value = brushSize;
    document.getElementById("editorBrushSize").value = brushSize;
    document.getElementById("brushSizeValue").textContent = `${brushSize} px`;
    document.getElementById("editorBrushSizeValue").textContent = `${brushSize} px`;
    document.getElementById("paintColor").value = paintColor;
    document.getElementById("editorColor").value = paintColor;
    document.getElementById("paintColorHex").value = paintColor.toUpperCase();
    document.getElementById("editorColorHex").value = paintColor.toUpperCase();
    document.querySelectorAll(".swatch").forEach(swatch => swatch.classList.toggle("selected", swatch.dataset.color === paintColor));
    artCanvas.style.cursor = activeTool === "moveArtwork" ? "move" : activeTool === "vectorSelect" ? "default" : activeTool === "picker" ? "copy" : "crosshair";
    document.getElementById("marqueeSelectionModes").classList.toggle("hidden", activeTool !== "marquee");
    document.querySelectorAll("[data-selection-mode]").forEach(button => {
      const active = button.dataset.selectionMode === selectionMode;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    renderBrushCursor(lastBrushCursorPoint);
  }

  function updateBrushCursor(event) {
    const frame = selectedFrame();
    if (paintMode && frame && activeTool === "marquee") {
      const point = paintPoint(event, artCanvas, frame);
      artCanvas.style.cursor = selectionContains(pixelSelection, point.x, point.y) ? "move" : "crosshair";
      renderBrushCursor(null);
      return;
    }
    if (!paintMode || !frame || !["brush", "eraser"].includes(activeTool)) {
      renderBrushCursor(null);
      return;
    }
    brushCursorFrameId = frame.id;
    lastBrushCursorPoint = paintPoint(event, artCanvas, frame);
    renderBrushCursor(lastBrushCursorPoint);
  }

  function renderBrushCursor(point) {
    const cursor = document.getElementById("brushCursor");
    const frame = selectedFrame();
    if (!point || !frame || !paintMode || brushCursorFrameId !== frame.id || !["brush", "eraser"].includes(activeTool)) {
      cursor.classList.add("hidden");
      return;
    }
    const pointX = Math.max(0, Math.min(frame.resolutionX - 1, point.x));
    const pointY = Math.max(0, Math.min(frame.resolutionY - 1, point.y));
    const start = -Math.floor((brushSize - 1) / 2);
    const left = Math.max(0, pointX + start);
    const top = Math.max(0, pointY + start);
    const right = Math.min(frame.resolutionX, pointX + start + brushSize);
    const bottom = Math.min(frame.resolutionY, pointY + start + brushSize);
    cursor.style.left = `${left * artZoom}px`;
    cursor.style.top = `${top * artZoom}px`;
    cursor.style.width = `${(right - left) * artZoom}px`;
    cursor.style.height = `${(bottom - top) * artZoom}px`;
    cursor.classList.remove("hidden");
  }

  function renderLayers() {
    layersList.replaceChildren();
    document.getElementById("emptyLayers").classList.toggle("hidden", elements.length + frames.length > 0);
    frames.forEach(frame => {
      const button = document.createElement("button");
      button.className = `layer-item${frame.id === selectedFrameId ? " selected" : ""}`;
      const icon = document.createElement("span");
      icon.className = "layer-emoji";
      icon.textContent = "▧";
      const name = document.createElement("span");
      name.textContent = `${frame.name} · ${frame.resolutionX} × ${frame.resolutionY}`;
      button.append(icon, name);
      button.addEventListener("click", () => selectFrame(frame.id));
      layersList.appendChild(button);
    });
    elements.forEach(item => {
      const button = document.createElement("button");
      button.className = `layer-item${item.id === selectedId ? " selected" : ""}`;
      const icon = document.createElement("span");
      icon.className = "layer-emoji";
      icon.textContent = icons[item.type];
      const name = document.createElement("span");
      name.textContent = item.label || friendly[item.type];
      button.append(icon, name);
      button.addEventListener("click", () => select(item.id));
      layersList.appendChild(button);
    });
  }

  function select(id) {
    selectedId = id;
    selectedFrameId = null;
    activeTab = "widgets";
    paintMode = false;
    render();
  }

  function selectFrame(id) {
    stopPlayback();
    if (selectedFrameId !== id) clearPixelSelection(false);
    selectedFrameId = id;
    selectedId = null;
    selectedVectorId = null;
    activeTab = "frames";
    setEditorMode("select");
  }

  function deleteDrawingFrame(id) {
    const index = frames.findIndex(frame => frame.id === id);
    if (index < 0) return;
    const shouldSelectReplacement = selectedFrameId === id || selectedFrameId === null;
    stopPlayback();
    frames.splice(index, 1);
    if (shouldSelectReplacement) {
      clearPixelSelection(false);
      selectedFrameId = frames.length ? frames[Math.min(index, frames.length - 1)].id : null;
      selectedId = null;
      selectedVectorId = null;
      activeTab = "frames";
    }
    snapshot();
    scheduleReferenceImageCleanup();
    if (shouldSelectReplacement) setEditorMode("select");
    else render();
  }

  function setEditorMode(mode) {
    if (mode === "paint") {
      openArtEditor();
      return;
    }
    if (painting) endPaint();
    stopPlayback();
    paintMode = false;
    document.getElementById("artEditor").classList.add("hidden");
    syncWorkspaceMode();
    render();
  }

  function syncWorkspaceMode() {
    document.getElementById("framesPanel").classList.toggle("hidden", activeTab !== "frames");
    document.getElementById("pixelsPanel").classList.toggle("hidden", activeTab !== "pixels");
    document.getElementById("widgetsPanel").classList.toggle("hidden", activeTab !== "widgets");
    document.getElementById("layersPanel").classList.toggle("hidden", activeTab !== "layers");
    document.querySelectorAll(".tab").forEach(tab => tab.classList.toggle("active", tab.dataset.tab === activeTab));
    document.getElementById("selectTool").classList.toggle("active", !paintMode);
    document.getElementById("brushTool").classList.toggle("active", paintMode && activeTool === "brush");
    document.getElementById("eraserTool").classList.toggle("active", paintMode && activeTool === "eraser");
  }

  function setPaintTool(tool) {
    if (activeTool !== tool) brushSizeWheelDelta = 0;
    activeTool = tool;
    if (tool === "marquee") selectedVectorId = null;
    if (!selectedFrame()) {
      activeTab = "frames";
      setEditorMode("select");
      notify("Add or select a frame before drawing.");
      return;
    }
    activeTab = "pixels";
    setEditorMode("paint");
    syncEditorTools();
  }

  function setPaintColor(color) {
    const normalized = normalizeHexColor(color);
    if (!normalized) {
      notify("Enter a valid hex color, such as #A1B2C3.");
      syncEditorTools();
      return;
    }
    paintColor = normalized;
    syncEditorTools();
  }

  function normalizeHexColor(value) {
    const hex = String(value).trim().replace(/^#/, "");
    if (/^[\da-f]{3}$/i.test(hex)) return `#${hex.split("").map(digit => digit + digit).join("")}`.toLowerCase();
    if (/^[\da-f]{6}$/i.test(hex)) return `#${hex.toLowerCase()}`;
    return null;
  }

  function paintPoint(event, canvas, frame) {
    const bounds = canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(frame.resolutionX - 1, Math.floor((event.clientX - bounds.left) / bounds.width * frame.resolutionX))),
      y: Math.max(0, Math.min(frame.resolutionY - 1, Math.floor((event.clientY - bounds.top) / bounds.height * frame.resolutionY)))
    };
  }

  async function importTraceImage(file) {
    const frame = selectedFrame();
    if (!frame) {
      notify("Select a drawing frame before adding a tracing image.");
      return;
    }
    if (!file || !["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.type)) {
      notify("Choose a JPEG, PNG, WebP, or GIF image.");
      return;
    }
    if (file.size > MAX_REFERENCE_IMAGE_FILE_SIZE) {
      notify("Tracing images must be 50 MB or smaller.");
      return;
    }
    const frameId = frame.id;
    const referenceImageId = nextId();
    let imageUrl;
    try {
      imageUrl = await verifyReferenceImage(file);
      await saveReferenceImage(referenceImageId, file);
    } catch (error) {
      if (imageUrl) URL.revokeObjectURL(imageUrl);
      notify(`Could not preserve the tracing image: ${error.message}`);
      return;
    }
    const targetFrame = frames.find(item => item.id === frameId);
    if (!targetFrame) {
      URL.revokeObjectURL(imageUrl);
      try {
        await deleteReferenceImageRecord(referenceImageId);
      } catch (error) {
        notify(`Could not remove an unused tracing image: ${error.message}`);
      }
      return;
    }
    targetFrame.referenceImage = null;
    targetFrame.referenceImageId = referenceImageId;
    targetFrame.referenceOpacity = Number(document.getElementById("traceImageOpacity").value) / 100;
    referenceImageUrls.set(referenceImageId, imageUrl);
    snapshot();
    render();
    scheduleReferenceImageCleanup();
    notify("Original image quality preserved. It stays out of your exported artwork.");
  }

  function verifyReferenceImage(file) {
    const url = URL.createObjectURL(file);
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(url);
      image.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("The selected file is not a readable image."));
      };
      image.src = url;
    });
  }

  function setTraceImageOpacity(value) {
    const frame = selectedFrame();
    const opacity = Number(value) / 100;
    if (!frame || (!frame.referenceImage && !frame.referenceImageId) || !Number.isFinite(opacity)) return;
    frame.referenceOpacity = Math.max(0, Math.min(1, opacity));
    const referenceImage = document.getElementById("traceReferenceImage");
    referenceImage.style.opacity = frame.referenceOpacity;
    document.getElementById("traceImageOpacityValue").textContent = `${Math.round(frame.referenceOpacity * 100)}%`;
    persist();
  }

  function removeTraceImage() {
    const frame = selectedFrame();
    if (!frame || (!frame.referenceImage && !frame.referenceImageId)) return;
    frame.referenceImage = null;
    frame.referenceImageId = null;
    frame.referenceOpacity = 0.35;
    snapshot();
    render();
    scheduleReferenceImageCleanup();
  }

  function pickPaintColor(event, frame) {
    const point = paintPoint(event, artCanvas, frame);
    const sampleCanvas = document.createElement("canvas");
    sampleCanvas.width = frame.resolutionX;
    sampleCanvas.height = frame.resolutionY;
    const context = sampleCanvas.getContext("2d", { willReadFrequently: true });
    if (!context) {
      notify("Could not sample a color from the canvas.");
      return;
    }
    const referenceImage = document.getElementById("traceReferenceImage");
    if ((frame.referenceImage || frame.referenceImageId) && referenceImage.complete && referenceImage.naturalWidth) {
      context.globalAlpha = frame.referenceOpacity;
      context.drawImage(referenceImage, 0, 0, frame.resolutionX, frame.resolutionY);
      context.globalAlpha = 1;
    }
    drawArtwork(context, frame, currentArtwork(frame));
    const [red, green, blue, alpha] = context.getImageData(point.x, point.y, 1, 1).data;
    if (!alpha) {
      notify("There is no visible color at that point to pick.");
      return;
    }
    const color = `#${[red, green, blue].map(channel => channel.toString(16).padStart(2, "0")).join("")}`;
    setPaintColor(color);
    notify(`Picked ${color.toUpperCase()}`);
  }

  function drawLine(frame, context, from, to) {
    let x = from.x;
    let y = from.y;
    const dx = Math.abs(to.x - from.x);
    const sx = from.x < to.x ? 1 : -1;
    const dy = -Math.abs(to.y - from.y);
    const sy = from.y < to.y ? 1 : -1;
    let error = dx + dy;
    const centerRows = new Map();
    while (true) {
      const bounds = centerRows.get(y);
      if (bounds) {
        bounds.left = Math.min(bounds.left, x);
        bounds.right = Math.max(bounds.right, x);
      } else {
        centerRows.set(y, { left: x, right: x });
      }
      if (x === to.x && y === to.y) break;
      const twiceError = 2 * error;
      if (twiceError >= dy) { error += dy; x += sx; }
      if (twiceError <= dx) { error += dx; y += sy; }
    }
    const start = -Math.floor((brushSize - 1) / 2);
    const centerYs = Array.from(centerRows.keys());
    const minCenterY = Math.min(...centerYs);
    const maxCenterY = Math.max(...centerYs);
    const firstRow = Math.max(0, minCenterY + start);
    const endRow = Math.min(frame.resolutionY, maxCenterY + start + brushSize);
    const pixels = currentArtwork(frame).pixels;
    const color = activeTool === "eraser" ? null : paintColor;
    if (color) context.fillStyle = color;
    for (let row = firstRow; row < endRow; row++) {
      const firstCenterY = Math.max(minCenterY, row - start - brushSize + 1);
      const lastCenterY = Math.min(maxCenterY, row - start);
      let leftCenter = Infinity;
      let rightCenter = -Infinity;
      for (let centerY = firstCenterY; centerY <= lastCenterY; centerY++) {
        const bounds = centerRows.get(centerY);
        if (!bounds) continue;
        leftCenter = Math.min(leftCenter, bounds.left);
        rightCenter = Math.max(rightCenter, bounds.right);
      }
      if (!Number.isFinite(leftCenter)) continue;
      const left = Math.max(0, leftCenter + start);
      const right = Math.min(frame.resolutionX, rightCenter + start + brushSize);
      const changedRuns = [];
      let runStart = null;
      for (let column = left; column < right; column++) {
        if (pixelSelection.size && !selectionContains(pixelSelection, column, row)) {
          if (runStart !== null) changedRuns.push([runStart, column]);
          runStart = null;
          continue;
        }
        const index = `${column},${row}`;
        if ((pixels[index] || null) === color) {
          if (runStart !== null) changedRuns.push([runStart, column]);
          runStart = null;
          continue;
        }
        if (color) pixels[index] = color;
        else delete pixels[index];
        if (runStart === null) runStart = column;
      }
      if (runStart !== null) changedRuns.push([runStart, right]);
      if (!changedRuns.length) continue;
      changedRuns.forEach(([runLeft, runRight]) => {
        if (color) context.fillRect(runLeft, row, runRight - runLeft, 1);
        else context.clearRect(runLeft, row, runRight - runLeft, 1);
      });
      strokeChanged = true;
    }
  }

  function beginPaint(event) {
    if (!paintMode || event.button !== 0) return;
    event.preventDefault();
    const frame = frames.find(item => item.id === event.currentTarget.dataset.frameId);
    if (!frame) return;
    updateBrushCursor(event);
    if (activeTool === "picker") {
      pickPaintColor(event, frame);
      return;
    }
    if (activeTool === "marquee") {
      beginMarqueeGesture(event, frame);
      return;
    }
    if (!canEditActiveLayer(currentArtwork(frame))) {
      notify("Show and unlock the selected layer before editing it.");
      return;
    }
    if (activeTool === "moveArtwork" || activeTool === "vectorSelect" || ["rect", "ellipse", "line", "path"].includes(activeTool)) {
      beginVectorGesture(event, frame);
      return;
    }
    painting = true;
    strokeChanged = false;
    paintingFrameId = frame.id;
    lastPaintPoint = paintPoint(event, event.currentTarget, frame);
    drawLine(frame, event.currentTarget.getContext("2d"), lastPaintPoint, lastPaintPoint);
    event.currentTarget.setPointerCapture(event.pointerId);
    window.addEventListener("pointerup", endPaint);
    window.addEventListener("pointercancel", endPaint);
  }

  function movePaint(event) {
    updateBrushCursor(event);
    if (!painting) return;
    const frame = frames.find(item => item.id === paintingFrameId);
    if (!frame) return;
    if (selectionGesture) {
      moveMarqueeGesture(event, frame);
      return;
    }
    if (vectorGesture) {
      moveVectorGesture(event, frame);
      return;
    }
    const point = paintPoint(event, event.currentTarget, frame);
    drawLine(frame, event.currentTarget.getContext("2d"), lastPaintPoint, point);
    lastPaintPoint = point;
  }

  function endPaint() {
    window.removeEventListener("pointerup", endPaint);
    window.removeEventListener("pointercancel", endPaint);
    if (!painting) return;
    painting = false;
    lastPaintPoint = null;
    const editedFrame = frames.find(item => item.id === paintingFrameId);
    const vectorFrame = vectorGesture && frames.find(item => item.id === paintingFrameId);
    const completedSelectionGesture = selectionGesture;
    if (completedSelectionGesture && completedSelectionGesture.kind === "move" && completedSelectionGesture.contentChanged) {
      strokeChanged = true;
    }
    if (vectorGesture && vectorGesture.kind === "draw" && vectorDraft && vectorFrame) {
      const artwork = currentArtwork(vectorFrame);
      if (vectorDraft.type === "path" ? vectorDraft.points.length > 1 : vectorDraft.width > 0 || vectorDraft.height > 0) {
        artwork.vectors.push(vectorDraft);
        selectedVectorId = vectorDraft.id;
        strokeChanged = true;
      }
    }
    vectorDraft = null;
    vectorGesture = null;
    selectionGesture = null;
    if (strokeChanged) {
      snapshot();
      const frame = frames.find(item => item.id === paintingFrameId);
      if (frame && ["brush", "eraser"].includes(activeTool)) selectionStatus.textContent = `${activeTool === "eraser" ? "Eraser" : "Brush"} · ${frame.resolutionX} × ${frame.resolutionY} px`;
      document.getElementById("editorPixelCount").textContent = frame ? paintedPixelCount(frame) : "0 painted pixels";
    }
    paintingFrameId = null;
    if (vectorFrame || completedSelectionGesture || (strokeChanged && editedFrame)) {
      renderArtEditorCanvas();
      renderFrames();
      renderAnimationTimeline();
    }
  }

  function beginVectorGesture(event, frame) {
    const point = paintPoint(event, event.currentTarget, frame);
    const artwork = currentArtwork(frame);
    if (!canEditActiveLayer(artwork)) {
      notify("Show and unlock the selected layer before editing it.");
      return;
    }
    if (activeTool === "moveArtwork") {
      if (!Object.keys(artwork.pixels).length && !artwork.vectors.length) {
        notify("This animation frame has no artwork to move.");
        return;
      }
      vectorGesture = {
        kind: "artwork-move",
        start: point,
        originalArtwork: cloneArtwork(artwork),
        bounds: artworkBounds(artwork)
      };
    } else if (activeTool === "vectorSelect") {
      const vector = artwork.vectors.slice().reverse().find(item => vectorContains(item, point));
      selectedVectorId = vector ? vector.id : null;
      if (!vector) {
        renderVectorOverlay(frame, artwork);
        return;
      }
      vectorGesture = {
        kind: "move",
        vectorId: vector.id,
        start: point,
        originalX: vector.x,
        originalY: vector.y,
        originalPoints: vector.points.map(item => ({ ...item })),
        changed: false
      };
    } else {
      vectorDraft = {
        id: nextId(),
        type: activeTool,
        x: point.x,
        y: point.y,
        width: 0,
        height: 0,
        color: paintColor,
        strokeWidth: brushSize,
        opacity: 1,
        points: [point]
      };
      vectorGesture = { kind: "draw", start: point };
    }
    painting = true;
    strokeChanged = false;
    paintingFrameId = frame.id;
    event.currentTarget.setPointerCapture(event.pointerId);
    window.addEventListener("pointerup", endPaint);
    window.addEventListener("pointercancel", endPaint);
    renderVectorOverlay(frame, artwork);
  }

  function vectorContains(vector, point) {
    const margin = Math.max(3, vector.strokeWidth);
    return point.x >= vector.x - margin && point.x <= vector.x + vector.width + margin &&
      point.y >= vector.y - margin && point.y <= vector.y + vector.height + margin;
  }

  function moveVectorGesture(event, frame) {
    const point = paintPoint(event, event.currentTarget, frame);
    const artwork = currentArtwork(frame);
    if (vectorGesture.kind === "artwork-move") {
      const { originalArtwork, bounds } = vectorGesture;
      const dx = Math.max(Math.ceil(-bounds.minX), Math.min(
        Math.floor(frame.resolutionX - bounds.maxX),
        point.x - vectorGesture.start.x
      ));
      const dy = Math.max(Math.ceil(-bounds.minY), Math.min(
        Math.floor(frame.resolutionY - bounds.maxY),
        point.y - vectorGesture.start.y
      ));
      artwork.pixels = Object.fromEntries(Object.entries(originalArtwork.pixels).map(([key, color]) => {
        const [x, y] = key.split(",").map(Number);
        return [`${x + dx},${y + dy}`, color];
      }));
      artwork.vectors = originalArtwork.vectors.map(vector => ({
        ...vector,
        x: vector.x + dx,
        y: vector.y + dy,
        points: vector.points.map(item => ({ x: item.x + dx, y: item.y + dy }))
      }));
      vectorGesture.changed = vectorGesture.changed || dx !== 0 || dy !== 0;
      strokeChanged = vectorGesture.changed;
      renderArtEditorCanvas();
      return;
    } else if (vectorGesture.kind === "move") {
      const vector = artwork.vectors.find(item => item.id === vectorGesture.vectorId);
      if (!vector) return;
      const dx = point.x - vectorGesture.start.x;
      const dy = point.y - vectorGesture.start.y;
      vector.x = Math.max(0, Math.min(frame.resolutionX, vectorGesture.originalX + dx));
      vector.y = Math.max(0, Math.min(frame.resolutionY, vectorGesture.originalY + dy));
      vector.points = vectorGesture.originalPoints.map(item => ({
        x: Math.max(0, Math.min(frame.resolutionX, item.x + dx)),
        y: Math.max(0, Math.min(frame.resolutionY, item.y + dy))
      }));
      vectorGesture.changed = vectorGesture.changed || dx !== 0 || dy !== 0;
      strokeChanged = vectorGesture.changed;
    } else if (vectorDraft) {
      if (vectorDraft.type === "path") {
        const last = vectorDraft.points[vectorDraft.points.length - 1];
        if (Math.abs(point.x - last.x) + Math.abs(point.y - last.y) >= 1) vectorDraft.points.push(point);
        const xs = vectorDraft.points.map(item => item.x);
        const ys = vectorDraft.points.map(item => item.y);
        vectorDraft.x = Math.min(...xs);
        vectorDraft.y = Math.min(...ys);
        vectorDraft.width = Math.max(...xs) - vectorDraft.x;
        vectorDraft.height = Math.max(...ys) - vectorDraft.y;
      } else {
        vectorDraft.x = Math.min(vectorGesture.start.x, point.x);
        vectorDraft.y = Math.min(vectorGesture.start.y, point.y);
        vectorDraft.width = Math.abs(point.x - vectorGesture.start.x);
        vectorDraft.height = Math.abs(point.y - vectorGesture.start.y);
        if (vectorDraft.type === "line") vectorDraft.points = [vectorGesture.start, point];
      }
    }
    renderVectorOverlay(frame, artwork);
  }

  function artworkBounds(artwork) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    const includePoint = (x, y) => {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    };
    Object.keys(artwork.pixels).forEach(key => {
      const [x, y] = key.split(",").map(Number);
      includePoint(x, y);
      includePoint(x + 1, y + 1);
    });
    artwork.vectors.forEach(vector => {
      includePoint(vector.x, vector.y);
      includePoint(vector.x + vector.width, vector.y + vector.height);
      vector.points.forEach(point => includePoint(point.x, point.y));
    });
    return Number.isFinite(minX)
      ? { minX, maxX, minY, maxY }
      : { minX: 0, maxX: 0, minY: 0, maxY: 0 };
  }

  function clearPixels() {
    const frame = selectedFrame();
    if (!frame) return;
    const artwork = currentArtwork(frame);
    if (!canEditActiveLayer(artwork)) {
      notify("Show and unlock the selected layer before clearing it.");
      return;
    }
    if (!Object.keys(artwork.pixels).length && !artwork.vectors.length) return;
    artwork.pixels = {};
    artwork.vectors = [];
    selectedVectorId = null;
    snapshot();
    render();
  }

  function beginFrameTransform(event) {
    if (paintMode || event.button !== 0) return;
    const frame = frames.find(item => item.id === event.currentTarget.dataset.frameId);
    if (!frame) return;
    event.preventDefault();
    selectedFrameId = frame.id;
    selectedId = null;
    activeTab = "frames";
    setEditorMode("select");
    const bounds = screen.getBoundingClientRect();
    dragState = {
      kind: event.target.classList.contains("frame-resize-handle") ? "resize-frame" : "move-frame",
      id: frame.id,
      startX: event.clientX,
      startY: event.clientY,
      x: frame.x,
      y: frame.y,
      width: frame.width,
      height: frame.height,
      changed: false,
      scaleX: screen.clientWidth / bounds.width,
      scaleY: screen.clientHeight / bounds.height
    };
    window.addEventListener("pointermove", moveFrameTransform);
    window.addEventListener("pointerup", endFrameTransform, { once: true });
  }

  function moveFrameTransform(event) {
    if (!dragState || !dragState.kind) return;
    const frame = frames.find(item => item.id === dragState.id);
    if (!frame) return;
    const dx = (event.clientX - dragState.startX) * dragState.scaleX;
    const dy = (event.clientY - dragState.startY) * dragState.scaleY;
    if (dragState.kind === "resize-frame") {
      if (frame.aspectLocked) {
        const ratio = dragState.width / dragState.height;
        const deltaScaleX = dx / dragState.width;
        const deltaScaleY = dy / dragState.height;
        const scaleDelta = Math.abs(deltaScaleX) >= Math.abs(deltaScaleY) ? deltaScaleX : deltaScaleY;
        const minScale = Math.max(80 / dragState.width, 80 / dragState.height);
        const maxScale = Math.min((screen.clientWidth - frame.x) / dragState.width, (screen.clientHeight - frame.y) / dragState.height);
        const scale = Math.max(minScale, Math.min(maxScale, 1 + scaleDelta));
        frame.width = Math.round(dragState.width * scale);
        frame.height = Math.round(dragState.height * scale);
      } else {
        frame.width = Math.round(Math.max(80, Math.min(screen.clientWidth - frame.x, dragState.width + dx)));
        frame.height = Math.round(Math.max(80, Math.min(screen.clientHeight - frame.y, dragState.height + dy)));
      }
    } else {
      frame.x = Math.round(Math.max(0, Math.min(screen.clientWidth - frame.width, dragState.x + dx)));
      frame.y = Math.round(Math.max(0, Math.min(screen.clientHeight - frame.height, dragState.y + dy)));
    }
    dragState.changed = true;
    const node = frameLayer.querySelector(`[data-frame-id="${frame.id}"]`);
    if (node) {
      node.style.left = `${frame.x}px`;
      node.style.top = `${frame.y}px`;
      node.style.width = `${frame.width}px`;
      node.style.height = `${frame.height}px`;
    }
    selectionStatus.textContent = `${frame.name} · ${frame.width} × ${frame.height}`;
  }

  function endFrameTransform() {
    window.removeEventListener("pointermove", moveFrameTransform);
    if (dragState && dragState.kind && dragState.changed) snapshot();
    dragState = null;
    render();
  }

  function changeFrameSize(widthValue, heightValue, changedDimension) {
    const frame = selectedFrame();
    if (!frame) return;
    let width = Number(widthValue);
    let height = Number(heightValue);
    if (frame.aspectLocked) {
      const ratio = frame.width / frame.height;
      if (changedDimension === "width") height = Math.round(width / ratio);
      else width = Math.round(height * ratio);
    }
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 80 || height < 80 ||
        width > screen.clientWidth || height > screen.clientHeight) {
      notify(`Frame dimensions must be at least 80 px and fit within the screen (${screen.clientWidth} × ${screen.clientHeight} px).`);
      renderProperties();
      return;
    }
    if (frame.width === width && frame.height === height) return;
    frame.width = width;
    frame.height = height;
    frame.x = Math.min(frame.x, screen.clientWidth - width);
    frame.y = Math.min(frame.y, screen.clientHeight - height);
    snapshot();
    render();
  }

  function changeFrameResolution(widthValue, heightValue) {
    const frame = selectedFrame();
    const width = Number(widthValue);
    const height = Number(heightValue);
    if (!frame) return;
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 ||
        width > MAX_RESOLUTION_SIDE || height > MAX_RESOLUTION_SIDE || width * height > MAX_PIXEL_COUNT) {
      notify(`Canvas dimensions must be 1–${MAX_RESOLUTION_SIDE} px per side and no more than ${MAX_PIXEL_COUNT.toLocaleString()} pixels total.`);
      render();
      return;
    }
    if (frame.resolutionX === width && frame.resolutionY === height) return;
    clearPixelSelection(false);
    const oldWidth = frame.resolutionX;
    const oldHeight = frame.resolutionY;
    frame.animationFrames.forEach(artwork => resizeArtwork(artwork, oldWidth, oldHeight, width, height));
    frame.resolutionX = width;
    frame.resolutionY = height;
    snapshot();
    render();
    if (paintMode) fitArtCanvas();
    renderArtEditorCanvas();
  }

  function resizeArtwork(artwork, oldWidth, oldHeight, width, height) {
    const scaleX = width / oldWidth;
    const scaleY = height / oldHeight;
    artwork.layers.forEach(layer => {
      const resizedPixels = {};
      Object.entries(layer.pixels).forEach(([point, color]) => {
        const [x, y] = point.split(",").map(Number);
        const startX = Math.floor(x * width / oldWidth);
        const endX = Math.max(startX, Math.ceil((x + 1) * width / oldWidth) - 1);
        const startY = Math.floor(y * height / oldHeight);
        const endY = Math.max(startY, Math.ceil((y + 1) * height / oldHeight) - 1);
        for (let newY = startY; newY <= endY && newY < height; newY++) {
          for (let newX = startX; newX <= endX && newX < width; newX++) resizedPixels[`${newX},${newY}`] = color;
        }
      });
      layer.pixels = resizedPixels;
      layer.vectors = layer.vectors.map(vector => ({
        ...vector,
        x: vector.x * scaleX,
        y: vector.y * scaleY,
        width: vector.width * scaleX,
        height: vector.height * scaleY,
        strokeWidth: vector.strokeWidth * (scaleX + scaleY) / 2,
        points: vector.points.map(point => ({ x: point.x * scaleX, y: point.y * scaleY }))
      }));
    });
  }

  function addAnimationFrame(duplicate) {
    const frame = selectedFrame();
    if (!frame) return;
    if (frame.animationFrames.length >= MAX_ANIMATION_FRAMES) {
      notify(`A drawing frame can contain at most ${MAX_ANIMATION_FRAMES} animation frames.`);
      return;
    }
    stopPlayback();
    const source = currentArtwork(frame);
    const artwork = duplicate ? cloneArtwork(source) : createArtworkFrame();
    frame.currentFrameIndex++;
    frame.animationFrames.splice(frame.currentFrameIndex, 0, artwork);
    selectedVectorId = null;
    snapshot();
    render();
  }

  function copyAnimationFrame() {
    const frame = selectedFrame();
    if (!frame) return;
    animationClipboard = cloneArtwork(currentArtwork(frame));
    renderAnimationTimeline();
    notify("Animation frame copied. Select where you want it, then paste.");
  }

  function pasteAnimationFrame() {
    const frame = selectedFrame();
    if (!frame || !animationClipboard) return;
    if (frame.animationFrames.length >= MAX_ANIMATION_FRAMES) {
      notify(`A drawing frame can contain at most ${MAX_ANIMATION_FRAMES} animation frames.`);
      return;
    }
    stopPlayback();
    frame.currentFrameIndex++;
    frame.animationFrames.splice(frame.currentFrameIndex, 0, cloneArtwork(animationClipboard));
    selectedVectorId = null;
    snapshot();
    render();
  }

  function deleteAnimationFrame() {
    const frame = selectedFrame();
    if (!frame || frame.animationFrames.length <= 1) return;
    stopPlayback();
    frame.animationFrames.splice(frame.currentFrameIndex, 1);
    frame.currentFrameIndex = Math.min(frame.currentFrameIndex, frame.animationFrames.length - 1);
    selectedVectorId = null;
    snapshot();
    render();
  }

  function setFrameDuration(value) {
    const frame = selectedFrame();
    const durationMs = Number(value);
    if (!frame || !Number.isInteger(durationMs) || durationMs < 20 || durationMs > 2000) {
      notify("Frame duration must be between 20 and 2,000 milliseconds.");
      renderAnimationTimeline();
      return;
    }
    const artwork = currentArtwork(frame);
    if (artwork.durationMs === durationMs) return;
    artwork.durationMs = durationMs;
    snapshot();
    renderAnimationTimeline();
  }

  function togglePlayback() {
    if (playing) {
      stopPlayback();
      return;
    }
    const frame = selectedFrame();
    if (!frame || frame.animationFrames.length < 2) {
      notify("Add another animation frame before playing.");
      return;
    }
    playing = true;
    renderAnimationTimeline();
    schedulePlaybackFrame();
  }

  function schedulePlaybackFrame() {
    const frame = selectedFrame();
    if (!playing || !frame) return;
    playbackTimer = setTimeout(() => {
      if (!playing || !selectedFrame()) return;
      const current = selectedFrame();
      current.currentFrameIndex = (current.currentFrameIndex + 1) % current.animationFrames.length;
      selectedVectorId = null;
      renderArtEditorCanvas();
      renderFrames();
      updateTimelineSelection();
      schedulePlaybackFrame();
    }, currentArtwork(frame).durationMs);
  }

  function stopPlayback() {
    playing = false;
    clearTimeout(playbackTimer);
    playbackTimer = null;
    if (!document.getElementById("artEditor").classList.contains("hidden")) renderAnimationTimeline();
  }

  function updateTimelineSelection() {
    const frame = selectedFrame();
    if (!frame) return;
    document.querySelectorAll(".timeline-frame").forEach((button, index) => {
      button.classList.toggle("active", index === frame.currentFrameIndex);
    });
    document.getElementById("frameDuration").value = currentArtwork(frame).durationMs;
  }

  function generateTween() {
    const frame = selectedFrame();
    if (!frame || frame.currentFrameIndex >= frame.animationFrames.length - 1) return;
    const steps = Number(document.getElementById("tweenSteps").value);
    if (!Number.isInteger(steps) || steps < 1 || steps > 24 ||
        frame.animationFrames.length + steps > MAX_ANIMATION_FRAMES) {
      notify(`Choose 1–24 tween frames; the animation limit is ${MAX_ANIMATION_FRAMES} frames.`);
      return;
    }
    stopPlayback();
    const start = currentArtwork(frame);
    const end = frame.animationFrames[frame.currentFrameIndex + 1];
    const durationMs = Math.max(20, Math.round((start.durationMs + end.durationMs) / 2));
    const tweenFrames = [];
    const startComposite = compositeArtwork(start);
    const endComposite = compositeArtwork(end);
    for (let step = 1; step <= steps; step++) {
      const amount = step / (steps + 1);
      const tween = createArtworkFrame(durationMs);
      tween.pixels = interpolatePixels(startComposite.pixels, endComposite.pixels, amount);
      tween.vectors = interpolateVectors(startComposite.vectors, endComposite.vectors, amount);
      tweenFrames.push(tween);
    }
    frame.animationFrames.splice(frame.currentFrameIndex + 1, 0, ...tweenFrames);
    snapshot();
    render();
  }

  function interpolatePixels(startPixels, endPixels, amount) {
    const pixels = {};
    const keys = new Set([...Object.keys(startPixels), ...Object.keys(endPixels)]);
    keys.forEach(key => {
      const from = startPixels[key];
      const to = endPixels[key];
      if (from && to) pixels[key] = interpolateColor(from, to, amount);
      else if (amount < 0.5 ? from : to) pixels[key] = amount < 0.5 ? from : to;
    });
    return pixels;
  }

  function interpolateVectors(startVectors, endVectors, amount) {
    const startById = new Map(startVectors.map(vector => [vector.id, vector]));
    const endById = new Map(endVectors.map(vector => [vector.id, vector]));
    const ids = new Set([...startById.keys(), ...endById.keys()]);
    return Array.from(ids, id => {
      const from = startById.get(id);
      const to = endById.get(id);
      if (!from) return { ...to, opacity: amount };
      if (!to) return { ...from, opacity: 1 - amount };
      if (from.type !== to.type || from.points.length !== to.points.length) return amount < 0.5 ? { ...from } : { ...to };
      return {
        ...from,
        x: interpolateNumber(from.x, to.x, amount),
        y: interpolateNumber(from.y, to.y, amount),
        width: interpolateNumber(from.width, to.width, amount),
        height: interpolateNumber(from.height, to.height, amount),
        strokeWidth: interpolateNumber(from.strokeWidth, to.strokeWidth, amount),
        color: interpolateColor(from.color, to.color, amount),
        points: from.points.map((point, index) => ({
          x: interpolateNumber(point.x, to.points[index].x, amount),
          y: interpolateNumber(point.y, to.points[index].y, amount)
        }))
      };
    });
  }

  function compositeArtwork(artwork) {
    const composite = { pixels: {}, vectors: [] };
    visibleArtLayers(artwork).forEach(layer => {
      Object.assign(composite.pixels, layer.pixels);
      composite.vectors.push(...layer.vectors);
    });
    return composite;
  }

  function interpolateNumber(from, to, amount) {
    return from + (to - from) * amount;
  }

  function interpolateColor(from, to, amount) {
    const channels = [1, 3, 5].map(index => {
      const start = parseInt(from.slice(index, index + 2), 16);
      const end = parseInt(to.slice(index, index + 2), 16);
      return Math.round(interpolateNumber(start, end, amount)).toString(16).padStart(2, "0");
    });
    return `#${channels.join("")}`;
  }

  function tracePixelsToVectors() {
    const frame = selectedFrame();
    if (!frame) return;
    const artwork = currentArtwork(frame);
    if (!canEditActiveLayer(artwork)) {
      notify("Show and unlock the selected layer before tracing it.");
      return;
    }
    if (!Object.keys(artwork.pixels).length) {
      notify("There are no painted pixels to trace.");
      return;
    }
    const merged = [];
    let active = new Map();
    for (let y = 0; y < frame.resolutionY; y++) {
      const row = new Map();
      let x = 0;
      while (x < frame.resolutionX) {
        const color = artwork.pixels[`${x},${y}`];
        if (!color) { x++; continue; }
        let length = 1;
        while (x + length < frame.resolutionX && artwork.pixels[`${x + length},${y}`] === color) length++;
        const key = `${x},${length},${color}`;
        const previous = active.get(key);
        const vector = previous || { id: nextId(), type: "rect", x, y, width: length, height: 1, color, strokeWidth: 0, opacity: 1, points: [] };
        if (previous) previous.height++;
        row.set(key, vector);
        if (!previous) merged.push(vector);
        x += length;
      }
      active = row;
      if (merged.length + artwork.vectors.length > MAX_VECTOR_OBJECTS) {
        notify(`Tracing would create more than ${MAX_VECTOR_OBJECTS.toLocaleString()} vector shapes. Reduce the artwork detail first.`);
        return;
      }
    }
    if (merged.length + artwork.vectors.length > MAX_VECTOR_OBJECTS) {
      notify(`Tracing would create more than ${MAX_VECTOR_OBJECTS.toLocaleString()} vector shapes. Reduce the artwork detail first.`);
      return;
    }
    artwork.vectors = artwork.vectors.concat(merged);
    artwork.pixels = {};
    selectedVectorId = null;
    snapshot();
    render();
    notify(`Converted pixel art into ${merged.length.toLocaleString()} scalable vector shapes.`);
  }

  function field(label, key, value, type = "text", extra = "") {
    if (type === "color") {
      return `<div ${extra}><label class="property-label">${label}</label><div class="color-input-wrap"><input type="color" data-key="${key}" value="${escapeAttr(value)}" aria-label="${escapeAttr(label)}"><input class="property-hex-input" type="text" data-hex-key="${key}" value="${escapeAttr(value.toUpperCase())}" maxlength="7" placeholder="#RRGGBB" aria-label="${escapeAttr(label)} hex code"></div></div>`;
    }
    return `<div ${extra}><label class="property-label">${label}</label><input class="property-input" data-key="${key}" type="${type}" value="${escapeAttr(value)}"></div>`;
  }
  function escapeHtml(value) { return String(value).replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char])); }
  function escapeAttr(value) { return escapeHtml(value); }

  function renderProperties() {
    const frame = selectedFrame();
    if (frame) {
      properties.innerHTML = `<div class="property-group"><div class="property-group-title">DRAWING FRAME</div><div class="frame-inspector-name">▧ ${escapeHtml(frame.name)}</div><p class="frame-inspector-copy">Drag the frame to reposition it. Use the corner handle to resize it.</p>
        <div class="field-row"><div><label class="property-label" for="frameSizeWidth">Width (px)</label><input class="frame-size-input" id="frameSizeWidth" type="number" min="80" max="${screen.clientWidth}" value="${frame.width}"></div>
        <div><label class="property-label" for="frameSizeHeight">Height (px)</label><input class="frame-size-input" id="frameSizeHeight" type="number" min="80" max="${screen.clientHeight}" value="${frame.height}"></div></div>
        <div class="toggle-row frame-size-lock-row"><span>Lock aspect ratio</span><button class="switch${frame.aspectLocked ? " on" : ""}" id="toggleFrameAspect" aria-label="Toggle aspect ratio lock"></button></div>
        <div class="field-row"><div><label class="property-label">Art resolution</label><div class="inspector-value">${frame.resolutionX} × ${frame.resolutionY} px</div></div><div><label class="property-label">Animation</label><div class="inspector-value">${frame.animationFrames.length} frame${frame.animationFrames.length === 1 ? "" : "s"}</div></div></div></div>`;
      const widthInput = document.getElementById("frameSizeWidth");
      const heightInput = document.getElementById("frameSizeHeight");
      widthInput.addEventListener("change", () => changeFrameSize(widthInput.value, heightInput.value, "width"));
      heightInput.addEventListener("change", () => changeFrameSize(widthInput.value, heightInput.value, "height"));
      document.getElementById("toggleFrameAspect").addEventListener("click", () => {
        frame.aspectLocked = !frame.aspectLocked;
        snapshot();
        renderProperties();
      });
      return;
    }
    const item = selectedElement();
    if (!item) {
      properties.innerHTML = `<div class="no-selection"><div class="selection-art"><span>⌖</span></div><h3>Nothing selected</h3><p>Select a frame or widget to edit your screen.</p></div>`;
      return;
    }
    let markup = `<div class="property-group"><div class="property-group-title">GENERAL</div>${field("Label", "label", item.label || "")}
      <div class="field-row">${field("X position", "x", item.x, "number")}${field("Y position", "y", item.y, "number")}</div>
      <div class="field-row">${field("Width", "width", item.width, "number")}${field("Height", "height", item.height, "number")}</div></div>`;
    if (item.type !== "divider" && item.type !== "container") {
      markup += `<div class="property-group"><div class="property-group-title">APPEARANCE</div>${field("Color", "color", item.color, "color")}`;
      if (item.fontSize !== undefined) markup += `<div style="margin-top:13px">${field("Font size", "fontSize", item.fontSize, "number")}</div>`;
      if (item.type === "text") markup += `<div class="field-row"><div><label class="property-label">Weight</label><div class="property-buttons"><button class="mini-button${item.bold ? " active" : ""}" data-bold="true">Bold</button><button class="mini-button${!item.bold ? " active" : ""}" data-bold="false">Regular</button></div></div><div><label class="property-label">Align</label><select class="property-select" data-key="align"><option value="left"${item.align === "left" ? " selected" : ""}>Left</option><option value="center"${item.align === "center" ? " selected" : ""}>Center</option><option value="right"${item.align === "right" ? " selected" : ""}>Right</option></select></div></div>`;
      markup += `</div>`;
    }
    markup += `<div class="property-group"><div class="property-group-title">POSITION</div><div class="toggle-row"><span>Lock position</span><button class="switch${item.locked ? " on" : ""}" data-lock aria-label="Toggle position lock"></button></div></div>`;
    properties.innerHTML = markup;
    properties.querySelectorAll("[data-key]").forEach(input => {
      input.addEventListener("input", () => {
        const key = input.dataset.key;
        const value = input.type === "number" ? Number(input.value) : input.value;
        if (input.type === "number" && (!Number.isFinite(value) || value < (key === "x" || key === "y" ? 0 : 1))) return;
        item[key] = value;
        if (input.type === "color") input.parentElement.querySelector(".property-hex-input").value = value.toUpperCase();
        renderCanvasOnly();
        renderLayers();
        persist();
      });
      input.addEventListener("change", snapshot);
    });
    properties.querySelectorAll("[data-hex-key]").forEach(input => {
      input.addEventListener("change", () => {
        const key = input.dataset.hexKey;
        const color = normalizeHexColor(input.value);
        if (!color) {
          input.value = item[key].toUpperCase();
          notify("Enter a valid hex color, such as #A1B2C3.");
          return;
        }
        item[key] = color;
        properties.querySelector(`[data-key="${key}"]`).value = color;
        input.value = color.toUpperCase();
        renderCanvasOnly();
        renderLayers();
        snapshot();
      });
      input.addEventListener("keydown", event => {
        if (event.key === "Enter") {
          event.preventDefault();
          input.blur();
        }
      });
    });
    properties.querySelectorAll("[data-bold]").forEach(button => button.addEventListener("click", () => {
      item.bold = button.dataset.bold === "true";
      snapshot();
      render();
    }));
    properties.querySelector("[data-lock]").addEventListener("click", () => {
      item.locked = !item.locked;
      snapshot();
      renderProperties();
    });
  }

  function renderCanvasOnly() {
    const old = screen.querySelector(`.screen-element[data-id="${selectedId}"]`);
    const item = selectedElement();
    if (old && item) old.replaceWith(renderElement(item));
  }

  function beginDrag(event) {
    if (event.button !== 0) return;
    const id = event.currentTarget.dataset.id;
    const item = elements.find(entry => entry.id === id);
    select(id);
    if (!item || item.locked) return;
    event.preventDefault();
    const bounds = screen.getBoundingClientRect();
    dragState = { id, startX: event.clientX, startY: event.clientY, x: item.x, y: item.y, scaleX: bounds.width / screen.offsetWidth, scaleY: bounds.height / screen.offsetHeight };
    window.addEventListener("pointermove", moveDrag);
    window.addEventListener("pointerup", endDrag, { once: true });
  }
  function moveDrag(event) {
    if (!dragState) return;
    const item = elements.find(entry => entry.id === dragState.id);
    if (!item) return;
    const maxX = screen.clientWidth - item.width;
    const maxY = screen.clientHeight - item.height;
    item.x = Math.min(maxX, Math.max(0, Math.round(dragState.x + (event.clientX - dragState.startX) / dragState.scaleX)));
    item.y = Math.min(maxY, Math.max(0, Math.round(dragState.y + (event.clientY - dragState.startY) / dragState.scaleY)));
    renderCanvasOnly();
    renderProperties();
  }
  function endDrag() {
    window.removeEventListener("pointermove", moveDrag);
    if (dragState) snapshot();
    dragState = null;
  }

  function deleteSelected() {
    if (paintMode) {
      const frame = selectedFrame();
      if (!frame) return;
      if (pixelSelection.size) {
        clearSelectedPixels();
        return;
      }
      if (!selectedVectorId) return;
      const artwork = currentArtwork(frame);
      if (!canEditActiveLayer(artwork)) {
        notify("Show and unlock the selected layer before deleting its vector.");
        return;
      }
      artwork.vectors = artwork.vectors.filter(vector => vector.id !== selectedVectorId);
      selectedVectorId = null;
      snapshot();
      render();
      return;
    }
    if (selectedFrameId) {
      deleteDrawingFrame(selectedFrameId);
      return;
    }
    if (!selectedId) return;
    elements = elements.filter(item => item.id !== selectedId);
    selectedId = null;
    snapshot();
    render();
  }

  function duplicateSelected() {
    const frame = selectedFrame();
    if (frame) {
      const clone = {
        ...frame,
        id: nextId(),
        name: `${frame.name} copy`,
        x: Math.min(frame.x + 14, screen.clientWidth - frame.width),
        y: Math.min(frame.y + 14, screen.clientHeight - frame.height),
        animationFrames: frame.animationFrames.map(cloneArtwork)
      };
      frames.push(clone);
      selectedFrameId = clone.id;
      snapshot();
      render();
      return;
    }
    const item = selectedElement();
    if (!item) return;
    const clone = { ...item, id: nextId(), x: Math.min(item.x + 14, screen.clientWidth - item.width), y: Math.min(item.y + 14, screen.clientHeight - item.height) };
    elements.push(clone);
    selectedId = clone.id;
    snapshot();
    render();
  }

  function undo() {
    if (historyIndex <= 0) return;
    if (playing) stopPlayback();
    historyIndex--;
    restoreSnapshot(history[historyIndex]);
    selectedId = null;
    persist();
    if (paintMode && !selectedFrame()) closeArtEditor();
    else {
      syncWorkspaceMode();
      render();
    }
    updateHistoryButtons();
  }
  function redo() {
    if (historyIndex >= history.length - 1) return;
    if (playing) stopPlayback();
    historyIndex++;
    restoreSnapshot(history[historyIndex]);
    selectedId = null;
    persist();
    syncWorkspaceMode();
    render();
    updateHistoryButtons();
  }
  function restoreSnapshot(value) {
    const previousFrameId = selectedFrameId;
    const saved = JSON.parse(value);
    if (Array.isArray(saved)) {
      elements = saved;
    } else {
      elements = saved.elements || [];
      frames = (saved.frames || []).map(validateFrame).filter(Boolean);
    }
    selectedFrameId = frames.some(frame => frame.id === previousFrameId) ? previousFrameId : null;
  }
  function updateHistoryButtons() {
    const undoDisabled = historyIndex <= 0;
    const redoDisabled = historyIndex >= history.length - 1;
    document.getElementById("undoBtn").disabled = undoDisabled;
    document.getElementById("redoBtn").disabled = redoDisabled;
    document.getElementById("editorUndo").disabled = undoDisabled;
    document.getElementById("editorRedo").disabled = redoDisabled;
  }

  function dartString(value) { return `'${String(value).replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\n/g, "\\n")}'`; }
  function dartColor(value) { return `const Color(0xFF${String(value).replace("#", "").toUpperCase()})`; }
  function dartWidget(item, scale) {
    const width = item.width * scale;
    const height = item.height * scale;
    const fontSize = (item.fontSize || 12) * scale;
    const child = (() => {
      switch (item.type) {
        case "text":
          return `Text(${dartString(item.label)}, textAlign: TextAlign.${item.align || "left"}, style: TextStyle(color: ${dartColor(item.color)}, fontSize: ${fontSize}, fontWeight: FontWeight.${item.bold ? "w700" : "w400"}))`;
        case "button":
          return `ElevatedButton(onPressed: () {}, style: ElevatedButton.styleFrom(backgroundColor: ${dartColor(item.color)}, foregroundColor: Colors.white, minimumSize: Size(${width}, ${height})), child: Text(${dartString(item.label)}))`;
        case "input":
          return `TextField(decoration: InputDecoration(hintText: ${dartString(item.label)}, border: OutlineInputBorder(borderRadius: BorderRadius.circular(6))))`;
        case "image":
          return `Container(width: ${width}, height: ${height}, decoration: BoxDecoration(color: ${dartColor(item.color)}, borderRadius: BorderRadius.circular(8)), child: const Center(child: Icon(Icons.image_outlined)))`;
        case "container":
          return `Container(width: ${width}, height: ${height}, decoration: BoxDecoration(color: ${dartColor(item.color)}, borderRadius: BorderRadius.circular(9)))`;
        case "divider":
          return `Container(width: ${width}, height: ${height}, color: ${dartColor(item.color)})`;
        case "icon":
          return `Icon(Icons.auto_awesome, size: ${fontSize}, color: ${dartColor(item.color)})`;
        case "avatar":
          return `CircleAvatar(radius: ${width / 2}, backgroundColor: ${dartColor(item.color)}, child: const Icon(Icons.person_outline))`;
        case "row":
          return `Container(width: ${width}, height: ${height}, decoration: BoxDecoration(color: ${dartColor(item.color)}, border: Border.all(color: ${dartColor(item.color)}), borderRadius: BorderRadius.circular(7)), child: const Row())`;
        case "column":
          return `Container(width: ${width}, height: ${height}, decoration: BoxDecoration(color: ${dartColor(item.color)}, border: Border.all(color: ${dartColor(item.color)}), borderRadius: BorderRadius.circular(7)), child: const Column())`;
        default: return "const SizedBox.shrink()";
      }
    })();
    return `Positioned(left: ${item.x * scale}, top: ${item.y * scale}, width: ${width}, height: ${height}, child: ${child})`;
  }

  function generateCode() {
    const scale = 393 / screen.clientWidth;
    const children = frames.map(frame => dartFrame(frame, scale)).concat(elements.map(item => dartWidget(item, scale)));
    const stackChildren = children.length ? children.map(line => `              ${line},`).join("\n") : "              const SizedBox.shrink(),";
    return `import 'dart:async';\nimport 'package:flutter/material.dart';\n\nclass HomeScreen extends StatelessWidget {\n  const HomeScreen({super.key});\n\n  @override\n  Widget build(BuildContext context) {\n    return Scaffold(\n      backgroundColor: const Color(0xFFFBFAFC),\n      body: SafeArea(\n        child: Stack(\n          children: [\n${stackChildren}\n          ],\n        ),\n      ),\n    );\n  }\n}${frames.length ? `\n\n${pixelPainterCode()}` : ""}`;
  }

  function pixelRunsForPixels(frame, pixels) {
    const runs = [];
    for (let y = 0; y < frame.resolutionY; y++) {
      let x = 0;
      while (x < frame.resolutionX) {
        const color = pixels[`${x},${y}`];
        if (!color) { x++; continue; }
        let length = 1;
        while (x + length < frame.resolutionX && pixels[`${x + length},${y}`] === color) length++;
        runs.push([x, y, length, color]);
        x += length;
      }
    }
    return runs;
  }

  function dartFrame(frame, scale) {
    const width = frame.width * scale;
    const height = frame.height * scale;
    const artwork = frame.animationFrames;
    const content = artwork.length > 1
      ? `AnimatedPixelFrame(pixelWidth: ${frame.resolutionX}, pixelHeight: ${frame.resolutionY}, frames: const <PixelAnimationFrame>[${artwork.map(item => `PixelAnimationFrame(durationMs: ${item.durationMs}, layers: ${dartLayerList(frame, item)})`).join(", ")}])`
      : `CustomPaint(painter: ${dartPainter(frame, artwork[0])})`;
    return `Positioned(left: ${frame.x * scale}, top: ${frame.y * scale}, width: ${width}, height: ${height}, child: Container(color: const Color(0xFFFBFAFC), child: ClipRect(child: ${content})))`;
  }

  function dartPixelList(frame, layer) {
    const data = pixelRunsForPixels(frame, layer.pixels)
      .map(run => `<int>[${run[0]}, ${run[1]}, ${run[2]}, 0xFF${run[3].slice(1).toUpperCase()}]`).join(", ");
    return `const <List<int>>[${data}]`;
  }

  function dartVectorList(layer) {
    const data = layer.vectors.map(vector => {
      const points = `const <double>[${vector.points.flatMap(point => [point.x, point.y]).join(", ")}]`;
      return `<dynamic>['${vector.type}', ${vector.x}, ${vector.y}, ${vector.width}, ${vector.height}, 0xFF${vector.color.slice(1).toUpperCase()}, ${vector.opacity}, ${vector.strokeWidth}, ${points}]`;
    }).join(", ");
    return `const <List<dynamic>>[${data}]`;
  }

  function dartLayerList(frame, artwork) {
    const data = visibleArtLayers(artwork).map(layer =>
      `PixelArtLayer(pixels: ${dartPixelList(frame, layer)}, vectors: ${dartVectorList(layer)})`
    ).join(", ");
    return `const <PixelArtLayer>[${data}]`;
  }

  function dartPainter(frame, artwork) {
    return `PixelFramePainter(${dartLayerList(frame, artwork)}, ${frame.resolutionX}, ${frame.resolutionY})`;
  }

  function pixelPainterCode() {
    return `class PixelAnimationFrame {\n  const PixelAnimationFrame({required this.durationMs, required this.layers});\n  final int durationMs;\n  final List<PixelArtLayer> layers;\n}\n\nclass PixelArtLayer {\n  const PixelArtLayer({required this.pixels, required this.vectors});\n  final List<List<int>> pixels;\n  final List<List<dynamic>> vectors;\n}\n\nclass AnimatedPixelFrame extends StatefulWidget {\n  const AnimatedPixelFrame({super.key, required this.frames, required this.pixelWidth, required this.pixelHeight});\n  final List<PixelAnimationFrame> frames;\n  final int pixelWidth;\n  final int pixelHeight;\n\n  @override\n  State<AnimatedPixelFrame> createState() => _AnimatedPixelFrameState();\n}\n\nclass _AnimatedPixelFrameState extends State<AnimatedPixelFrame> {\n  int _index = 0;\n  Timer? _timer;\n\n  @override\n  void initState() {\n    super.initState();\n    _scheduleNext();\n  }\n\n  void _scheduleNext() {\n    if (widget.frames.length < 2) return;\n    _timer = Timer(Duration(milliseconds: widget.frames[_index].durationMs), () {\n      if (!mounted) return;\n      setState(() => _index = (_index + 1) % widget.frames.length);\n      _scheduleNext();\n    });\n  }\n\n  @override\n  void dispose() {\n    _timer?.cancel();\n    super.dispose();\n  }\n\n  @override\n  Widget build(BuildContext context) {\n    final frame = widget.frames[_index];\n    return CustomPaint(painter: PixelFramePainter(frame.layers, widget.pixelWidth, widget.pixelHeight));\n  }\n}\n\nclass PixelFramePainter extends CustomPainter {\n  const PixelFramePainter(this.layers, this.pixelWidth, this.pixelHeight);\n  final List<PixelArtLayer> layers;\n  final int pixelWidth;\n  final int pixelHeight;\n\n  @override\n  void paint(Canvas canvas, Size size) {\n    final cellWidth = size.width / pixelWidth;\n    final cellHeight = size.height / pixelHeight;\n    for (final layer in layers) {\n      final pixelPaint = Paint()..isAntiAlias = false;\n      for (final pixel in layer.pixels) {\n        pixelPaint.color = Color(pixel[3]);\n        canvas.drawRect(Rect.fromLTWH(pixel[0] * cellWidth, pixel[1] * cellHeight, pixel[2] * cellWidth, cellHeight), pixelPaint);\n      }\n      for (final vector in layer.vectors) {\n        final type = vector[0] as String;\n        final paint = Paint()\n              ..color = Color(vector[5] as int).withOpacity((vector[6] as num).toDouble())\n          ..strokeWidth = (vector[7] as num).toDouble()\n          ..strokeCap = StrokeCap.round\n          ..strokeJoin = StrokeJoin.round\n          ..isAntiAlias = true;\n        final x = (vector[1] as num).toDouble() * cellWidth;\n        final y = (vector[2] as num).toDouble() * cellHeight;\n        final width = (vector[3] as num).toDouble() * cellWidth;\n        final height = (vector[4] as num).toDouble() * cellHeight;\n        if (type == 'rect') {\n          canvas.drawRect(Rect.fromLTWH(x, y, width, height), paint);\n        } else if (type == 'ellipse') {\n          canvas.drawOval(Rect.fromLTWH(x, y, width, height), paint);\n        } else {\n          final values = vector[8] as List<double>;\n          if (values.length < 4) continue;\n          final path = Path()..moveTo(values[0] * cellWidth, values[1] * cellHeight);\n          for (var i = 2; i + 1 < values.length; i += 2) {\n            path.lineTo(values[i] * cellWidth, values[i + 1] * cellHeight);\n          }\n          canvas.drawPath(path, paint..style = PaintingStyle.stroke);\n        }\n      }\n    }\n  }\n\n  @override\n  bool shouldRepaint(covariant PixelFramePainter oldDelegate) => oldDelegate.layers != layers;\n}`;
  }

  function svgMarkup(frame, artwork = currentArtwork(frame)) {
    const layers = visibleArtLayers(artwork).map(layer => {
      const raster = pixelRunsForPixels(frame, layer.pixels).map(run =>
        `<rect x="${run[0]}" y="${run[1]}" width="${run[2]}" height="1" fill="${run[3]}"/>`
      ).join("");
      const vectors = layer.vectors.map(vector => {
        if (vector.type === "rect") return `<rect x="${vector.x}" y="${vector.y}" width="${vector.width}" height="${vector.height}" fill="${vector.color}" opacity="${vector.opacity}"/>`;
        if (vector.type === "ellipse") return `<ellipse cx="${vector.x + vector.width / 2}" cy="${vector.y + vector.height / 2}" rx="${vector.width / 2}" ry="${vector.height / 2}" fill="${vector.color}" opacity="${vector.opacity}"/>`;
        const points = vector.points.map(point => `${point.x},${point.y}`).join(" ");
        return `<polyline points="${points}" fill="none" stroke="${vector.color}" stroke-width="${vector.strokeWidth}" stroke-linecap="round" stroke-linejoin="round" opacity="${vector.opacity}"/>`;
      }).join("");
      return raster + vectors;
    }).join("");
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${frame.resolutionX}" height="${frame.resolutionY}" viewBox="0 0 ${frame.resolutionX} ${frame.resolutionY}">${layers}</svg>`;
  }

  function downloadSvg() {
    const frame = selectedFrame();
    if (!frame) return;
    downloadBlob(new Blob([svgMarkup(frame)], { type: "image/svg+xml;charset=utf-8" }), `${safeFileName(frame.name)}.svg`, "SVG downloaded.");
  }

  function encodeAnimatedGif(width, height, frames) {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 ||
        width > 65535 || height > 65535 || !frames.length) throw new Error("GIF dimensions or frame list are invalid.");
    const bytes = [];
    const writeString = value => Array.from(value, character => bytes.push(character.charCodeAt(0)));
    const writeWord = value => { bytes.push(value & 255, (value >> 8) & 255); };
    const writeBytes = values => values.forEach(value => bytes.push(value));
    writeString("GIF89a");
    writeWord(width);
    writeWord(height);
    bytes.push(0xF7, 0, 0);
    for (let index = 0; index < 256; index++) {
      bytes.push(
        Math.round(((index >> 5) & 7) * 255 / 7),
        Math.round(((index >> 2) & 7) * 255 / 7),
        Math.round((index & 3) * 255 / 3)
      );
    }
    writeBytes([0x21, 0xFF, 0x0B]);
    writeString("NETSCAPE2.0");
    writeBytes([0x03, 0x01, 0x00, 0x00, 0x00]);
    frames.forEach(frame => {
      const data = frame.imageData && frame.imageData.data;
      if (!data || data.length !== width * height * 4) throw new Error("Animation frames must all have the same valid image size.");
      const indices = new Uint8Array(width * height);
      for (let pixel = 0; pixel < indices.length; pixel++) {
        const offset = pixel * 4;
        indices[pixel] = ((data[offset] >> 5) << 5) | ((data[offset + 1] >> 5) << 2) | (data[offset + 2] >> 6);
      }
      const delay = Math.max(2, Math.min(65535, Math.round((frame.delayMs || 100) / 10)));
      writeBytes([0x21, 0xF9, 0x04, 0x00]);
      writeWord(delay);
      writeBytes([0x00, 0x00, 0x2C, 0x00, 0x00, 0x00, 0x00]);
      writeWord(width);
      writeWord(height);
      writeBytes([0x00, 0x08]);
      const compressed = encodeGifLzw(indices);
      for (let offset = 0; offset < compressed.length; offset += 255) {
        const block = compressed.subarray(offset, offset + 255);
        bytes.push(block.length);
        writeBytes(block);
      }
      bytes.push(0x00);
    });
    bytes.push(0x3B);
    return new Blob([new Uint8Array(bytes)], { type: "image/gif" });
  }

  function encodeGifLzw(indices) {
    const clearCode = 256;
    const endCode = 257;
    const dictionary = new Map();
    const output = [];
    const codeSize = 9;
    let nextCode = 258;
    let bitBuffer = 0;
    let bitCount = 0;
    const emit = code => {
      bitBuffer |= code << bitCount;
      bitCount += codeSize;
      while (bitCount >= 8) {
        output.push(bitBuffer & 255);
        bitBuffer >>>= 8;
        bitCount -= 8;
      }
    };
    const reset = () => { dictionary.clear(); nextCode = 258; };
    emit(clearCode);
    if (indices.length) {
      let prefix = indices[0];
      for (let index = 1; index < indices.length; index++) {
        const next = indices[index];
        const key = prefix * 256 + next;
        const found = dictionary.get(key);
        if (found !== undefined) {
          prefix = found;
          continue;
        }
        emit(prefix);
        if (nextCode < 511) {
          dictionary.set(key, nextCode++);
        } else {
          emit(clearCode);
          reset();
        }
        prefix = next;
      }
      emit(prefix);
    }
    emit(endCode);
    if (bitCount) output.push(bitBuffer & 255);
    return new Uint8Array(output);
  }

  function downloadGif() {
    const frame = selectedFrame();
    if (!frame) return;
    if (frame.resolutionX * frame.resolutionY * frame.animationFrames.length > 32_000_000) {
      notify("This animation is too large to encode as a GIF. Reduce its canvas size or frame count.");
      return;
    }
    try {
      const canvas = document.createElement("canvas");
      canvas.width = frame.resolutionX;
      canvas.height = frame.resolutionY;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      const outputFrames = frame.animationFrames.map(artwork => {
        context.fillStyle = "#fbfafc";
        context.fillRect(0, 0, canvas.width, canvas.height);
        drawArtwork(context, frame, artwork);
        return { imageData: context.getImageData(0, 0, canvas.width, canvas.height), delayMs: artwork.durationMs };
      });
      const blob = encodeAnimatedGif(frame.resolutionX, frame.resolutionY, outputFrames);
      downloadBlob(blob, `${safeFileName(frame.name)}.gif`, "Animated GIF downloaded.");
    } catch (error) {
      notify(`Could not create GIF: ${error.message}`);
    }
  }

  function safeFileName(value) {
    return String(value).trim().replace(/[^\w-]+/g, "-").replace(/^-+|-+$/g, "") || "pixel-art";
  }

  function downloadBlob(blob, filename, message) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
    notify(message);
  }

  function openCodeModal() {
    document.getElementById("codeOutput").textContent = generateCode();
    document.getElementById("codeModal").classList.remove("hidden");
  }
  function closeCodeModal() { document.getElementById("codeModal").classList.add("hidden"); }
  function downloadCode() {
    const blob = new Blob([generateCode()], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "home_screen.dart";
    link.click();
    URL.revokeObjectURL(url);
    notify("Flutter file downloaded.");
  }
  async function copyCode() {
    try {
      await navigator.clipboard.writeText(generateCode());
      notify("Flutter code copied to clipboard.");
    } catch (error) {
      notify("Clipboard access is unavailable. Download the .dart file instead.");
    }
  }

  document.querySelectorAll("[data-type]").forEach(button => button.addEventListener("click", () => {
    activeTab = "widgets";
    setEditorMode("select");
    addElement(button.dataset.type);
  }));
  document.getElementById("addFirstBtn").addEventListener("click", createFrame);
  document.getElementById("addFrame").addEventListener("click", createFrame);
  document.getElementById("addFrameFromPixels").addEventListener("click", createFrame);
  document.getElementById("deleteSelected").addEventListener("click", deleteSelected);
  document.getElementById("undoBtn").addEventListener("click", undo);
  document.getElementById("redoBtn").addEventListener("click", redo);
  document.getElementById("editorUndo").addEventListener("click", undo);
  document.getElementById("editorRedo").addEventListener("click", redo);
  document.getElementById("addArtLayer").addEventListener("click", addArtLayer);
  document.getElementById("moveArtLayerUp").addEventListener("click", () => moveArtLayer(1));
  document.getElementById("moveArtLayerDown").addEventListener("click", () => moveArtLayer(-1));
  document.getElementById("deleteArtLayer").addEventListener("click", deleteArtLayer);
  document.getElementById("exportTopBtn").addEventListener("click", openCodeModal);
  document.getElementById("previewBtn").addEventListener("click", () => notify("You’re already viewing the live phone preview."));
  document.getElementById("closeModal").addEventListener("click", closeCodeModal);
  document.getElementById("codeModal").addEventListener("click", event => { if (event.target.id === "codeModal") closeCodeModal(); });
  document.getElementById("downloadCode").addEventListener("click", downloadCode);
  document.getElementById("copyCode").addEventListener("click", copyCode);
  document.getElementById("gridToggle").addEventListener("click", event => {
    gridVisible = !gridVisible;
    renderFrames();
    renderArtEditorCanvas();
    document.getElementById("canvasStage").classList.toggle("no-grid", !gridVisible);
    document.getElementById("editorGridToggle").classList.toggle("active", gridVisible);
    event.currentTarget.classList.toggle("active");
  });
  document.getElementById("editorGridToggle").addEventListener("click", event => {
    gridVisible = !gridVisible;
    renderFrames();
    renderArtEditorCanvas();
    document.getElementById("canvasStage").classList.toggle("no-grid", !gridVisible);
    document.getElementById("gridToggle").classList.toggle("active", gridVisible);
    event.currentTarget.classList.toggle("active", gridVisible);
  });
  function setZoom(value) {
    zoom = Math.min(3, Math.max(0.65, value));
    document.getElementById("phoneFrame").style.setProperty("--zoom", zoom);
    document.getElementById("zoomValue").textContent = `${Math.round(zoom * 100)}%`;
    document.getElementById("canvasStage").classList.toggle("zoomed", zoom > 1);
    renderFrames();
  }
  document.getElementById("zoomOut").addEventListener("click", () => setZoom(zoom - .25));
  document.getElementById("zoomIn").addEventListener("click", () => setZoom(zoom + .25));
  document.getElementById("fitBtn").addEventListener("click", () => setZoom(1));
  document.getElementById("selectTool").addEventListener("click", () => {
    activeTab = "frames";
    setEditorMode("select");
  });
  document.getElementById("brushTool").addEventListener("click", () => setPaintTool("brush"));
  document.getElementById("eraserTool").addEventListener("click", () => setPaintTool("eraser"));
  document.getElementById("brushMode").addEventListener("click", () => setPaintTool("brush"));
  document.getElementById("eraserMode").addEventListener("click", () => setPaintTool("eraser"));
  document.getElementById("editorBrushMode").addEventListener("click", () => setPaintTool("brush"));
  document.getElementById("editorEraserMode").addEventListener("click", () => setPaintTool("eraser"));
  document.getElementById("editorPickerMode").addEventListener("click", () => setPaintTool("picker"));
  document.getElementById("marqueeTool").addEventListener("click", () => setPaintTool("marquee"));
  document.getElementById("deleteMarqueePixels").addEventListener("click", clearSelectedPixels);
  document.getElementById("cutMarqueePixels").addEventListener("click", cutSelectedPixels);
  document.getElementById("copyMarqueePixels").addEventListener("click", copySelectedPixels);
  document.getElementById("pasteMarqueePixels").addEventListener("click", pasteSelectedPixels);
  document.getElementById("vectorSelectTool").addEventListener("click", () => setPaintTool("vectorSelect"));
  document.getElementById("moveArtworkTool").addEventListener("click", () => setPaintTool("moveArtwork"));
  document.querySelectorAll("[data-vector-tool]").forEach(button => button.addEventListener("click", () => setPaintTool(button.dataset.vectorTool)));
  document.querySelectorAll("[data-selection-mode]").forEach(button => button.addEventListener("click", () => {
    selectionMode = button.dataset.selectionMode;
    syncEditorTools();
  }));
  document.getElementById("deselectPixels").addEventListener("click", () => clearPixelSelection());
  document.getElementById("traceVectors").addEventListener("click", tracePixelsToVectors);
  document.getElementById("addTraceImage").addEventListener("click", () => document.getElementById("traceImageInput").click());
  document.getElementById("traceImageInput").addEventListener("change", event => {
    importTraceImage(event.target.files[0]);
    event.target.value = "";
  });
  document.getElementById("traceImageOpacity").addEventListener("input", event => setTraceImageOpacity(event.target.value));
  document.getElementById("removeTraceImage").addEventListener("click", removeTraceImage);
  document.getElementById("openFrameEditor").addEventListener("click", openArtEditor);
  document.getElementById("closeEditor").addEventListener("click", closeArtEditor);
  document.getElementById("editorDone").addEventListener("click", closeArtEditor);
  document.getElementById("applyFrameResolution").addEventListener("click", () => {
    changeFrameResolution(
      document.getElementById("frameResolutionWidth").value,
      document.getElementById("frameResolutionHeight").value
    );
  });
  document.getElementById("applyEditorResolution").addEventListener("click", () => {
    changeFrameResolution(
      document.getElementById("editorResolutionWidth").value,
      document.getElementById("editorResolutionHeight").value
    );
  });
  document.getElementById("editorZoomOut").addEventListener("click", () => setArtZoom(artZoom / 1.25));
  document.getElementById("editorZoomIn").addEventListener("click", () => setArtZoom(artZoom * 1.25));
  document.getElementById("editorFit").addEventListener("click", () => {
    fitArtCanvas();
    renderArtEditorCanvas();
  });
  document.getElementById("addAnimationFrame").addEventListener("click", () => addAnimationFrame(false));
  document.getElementById("duplicateAnimationFrame").addEventListener("click", () => addAnimationFrame(true));
  document.getElementById("copyAnimationFrame").addEventListener("click", copyAnimationFrame);
  document.getElementById("pasteAnimationFrame").addEventListener("click", pasteAnimationFrame);
  document.getElementById("deleteAnimationFrame").addEventListener("click", deleteAnimationFrame);
  document.getElementById("togglePlayback").addEventListener("click", togglePlayback);
  document.getElementById("frameDuration").addEventListener("change", event => setFrameDuration(event.target.value));
  document.getElementById("generateTween").addEventListener("click", generateTween);
  document.getElementById("downloadSvg").addEventListener("click", downloadSvg);
  document.getElementById("downloadGif").addEventListener("click", downloadGif);
  document.getElementById("paintColor").addEventListener("input", event => setPaintColor(event.target.value));
  document.getElementById("editorColor").addEventListener("input", event => setPaintColor(event.target.value));
  ["paintColorHex", "editorColorHex"].forEach(id => {
    const input = document.getElementById(id);
    input.addEventListener("change", () => {
      const color = normalizeHexColor(input.value);
      if (!color) {
        input.value = paintColor.toUpperCase();
        notify("Enter a valid hex color, such as #A1B2C3.");
        return;
      }
      setPaintColor(color);
    });
    input.addEventListener("keydown", event => {
      if (event.key === "Enter") {
        event.preventDefault();
        input.blur();
      }
    });
  });
  document.querySelectorAll(".swatch").forEach(swatch => swatch.addEventListener("click", () => setPaintColor(swatch.dataset.color)));
  document.getElementById("brushSize").addEventListener("input", event => {
    brushSize = Math.max(1, Math.min(MAX_BRUSH_SIZE, Number(event.target.value)));
    brushSizeWheelDelta = 0;
    syncEditorTools();
  });
  document.getElementById("editorBrushSize").addEventListener("input", event => {
    brushSize = Math.max(1, Math.min(MAX_BRUSH_SIZE, Number(event.target.value)));
    brushSizeWheelDelta = 0;
    syncEditorTools();
  });
  artCanvas.addEventListener("pointerdown", beginPaint);
  artCanvas.addEventListener("pointermove", movePaint);
  artCanvas.addEventListener("pointerup", endPaint);
  artCanvas.addEventListener("pointercancel", endPaint);
  artCanvas.addEventListener("lostpointercapture", endPaint);
  artCanvas.addEventListener("pointerleave", () => {
    lastBrushCursorPoint = null;
    brushCursorFrameId = null;
    renderBrushCursor(null);
  });
  artCanvas.addEventListener("wheel", zoomArtWithWheel, { passive: false });
  document.getElementById("clearPixels").addEventListener("click", clearPixels);
  document.querySelectorAll(".tab").forEach(tab => tab.addEventListener("click", () => {
    activeTab = tab.dataset.tab;
    if (activeTab === "pixels") {
      if (selectedFrame()) setPaintTool(activeTool);
      else setEditorMode("select");
    } else {
      setEditorMode("select");
    }
  }));
  document.getElementById("widgetSearch").addEventListener("input", event => {
    const query = event.target.value.trim().toLowerCase();
    document.querySelectorAll(".widget-tile, .widget-row").forEach(button => {
      button.classList.toggle("hidden", !button.textContent.toLowerCase().includes(query));
    });
  });
  screen.addEventListener("click", event => {
    if (event.target === screen) {
      selectedId = null;
      selectedFrameId = null;
      paintMode = false;
      render();
    }
  });
  document.addEventListener("keydown", event => {
    const target = event.target;
    const editing = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement;
    const artEditorOpen = !document.getElementById("artEditor").classList.contains("hidden");
    const hasModifier = event.ctrlKey || event.metaKey || event.altKey || event.shiftKey;
    if (artEditorOpen && !editing && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "c") {
      event.preventDefault();
      if (pixelSelection.size) copySelectedPixels();
      else copyAnimationFrame();
    }
    if (artEditorOpen && !editing && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "v") {
      event.preventDefault();
      if (pixelSelection.size) {
        if (pixelClipboard) pasteSelectedPixels();
        else notify("Copy pixels before pasting into a marquee selection.");
      } else {
        pasteAnimationFrame();
      }
    }
    if (artEditorOpen && !editing && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "x" && pixelSelection.size) {
      event.preventDefault();
      cutSelectedPixels();
    }
    if ((event.key === "Delete" || event.key === "Backspace") && !editing) { event.preventDefault(); deleteSelected(); }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "d" && !editing) { event.preventDefault(); duplicateSelected(); }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z" && !editing) { event.preventDefault(); event.shiftKey ? redo() : undo(); }
    if (!editing && !hasModifier && event.key.toLowerCase() === "b") setPaintTool("brush");
    if (!editing && !hasModifier && event.key.toLowerCase() === "e") setPaintTool("eraser");
    if (!editing && !hasModifier && event.key.toLowerCase() === "x" && paintMode) setPaintTool("picker");
    if (!editing && !hasModifier && event.key.toLowerCase() === "m" && paintMode) setPaintTool("moveArtwork");
    if (!editing && !hasModifier && event.key.toLowerCase() === "r" && paintMode) setPaintTool("rect");
    if (!editing && !hasModifier && event.key.toLowerCase() === "o" && paintMode) setPaintTool("ellipse");
    if (!editing && !hasModifier && event.key.toLowerCase() === "l" && paintMode) setPaintTool("line");
    if (!editing && !hasModifier && event.key.toLowerCase() === "v" && paintMode) setPaintTool("vectorSelect");
    if (event.key === "Escape") {
      if (artEditorOpen && pixelSelection.size) clearPixelSelection();
      else if (artEditorOpen) closeArtEditor();
      else closeCodeModal();
    }
  });

  restore();
  updateHistoryButtons();
  render();
})();
