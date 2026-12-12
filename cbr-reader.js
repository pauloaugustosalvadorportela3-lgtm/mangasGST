// ==========================================
// LEITOR CBR — QuadrinhosGST
// Página por página, com zoom, retomada e download com progresso.
// ==========================================

import { formatFileSize, trapFocus } from "./utils.js";
import { getFileURL, getDownloadURL, downloadWithProgress } from "./api.js";
import { createViewerGestures } from "./gestures.js";

const $ = id => document.getElementById(id);

const modal = $("readerModal");
const container = $("readerContainer");
const titleElement = $("readerTitle");
const fileNameElement = $("readerFileName");
const loadingElement = $("readerLoading");
const loadingText = $("readerLoadingText");
const loadingBarWrap = $("readerLoadingBarWrap");
const loadingBar = $("readerLoadingBar");
const errorElement = $("readerError");
const viewport = $("readerViewport");
const pageImage = $("cbrPageImage");
const pageInput = $("currentPage");
const totalPagesLabel = $("totalPages");
const progressBar = $("readerProgress");
const zoomLabel = $("zoomLevel");
const downloadLink = $("readerDownload");
const closeButton = $("closeReader");
const previousButton = $("prevPage");
const nextButton = $("nextPage");
const zoomOutButton = $("zoomOut");
const zoomInButton = $("zoomIn");
const fullscreenButton = $("fullscreenReader");
const settingsButton = $("cbrReadingSettingsBtn");
const settingsModal = $("cbrReadingSettings");
const settingsApply = $("cbrReadingApply");
const settingsCancel = $("cbrReadingCancel");
const settingsOptions = [...document.querySelectorAll('input[name="cbrReadingMode"]')];

// ------------------------------------------
// Estado
// ------------------------------------------

let archivePromise = null;
let activeArchive = null;
let pageEntries = [];
let currentPageIndex = 0;
let currentFileName = "";
let pageLoadToken = 0;
let fetchController = null;
let releaseFocusTrap = null;
let session = { onPageChange: null, onClose: null };
const READING_MODE_KEY = "quadrinhosgst-reading-direction";
let mangaMode = localStorage.getItem(READING_MODE_KEY) === "rtl";

const pageUrlCache = new Map();

// A biblioteca de descompactação só é baixada quando alguém abre um CBR.
function loadArchive() {
  if (!archivePromise) {
    archivePromise = import("https://esm.sh/libarchive.js@2.0.2")
      .then(({ Archive }) => {
        Archive.init({ workerUrl: "./vendor/libarchive/worker-bundle.js" });
        return Archive;
      })
      .catch(error => {
        archivePromise = null;
        throw error;
      });
  }

  return archivePromise;
}

// ------------------------------------------
// Zoom e gestos
// ------------------------------------------

function applyZoomTransform(zoom, translateX, translateY) {
  pageImage.style.transformOrigin = "0 0";
  pageImage.style.transform =
    `translate3d(${translateX}px, ${translateY}px, 0) scale(${zoom})`;

  zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
}

const gestures = createViewerGestures({
  viewport,
  isActive: () => !modal.hidden,
  getBase: () => {
    const viewportRect = viewport.getBoundingClientRect();
    const imageRect = pageImage.getBoundingClientRect();
    const { translateX, translateY } = gestures.getTransform();

    return {
      left: imageRect.left - viewportRect.left - translateX,
      top: imageRect.top - viewportRect.top - translateY
    };
  },
  apply: applyZoomTransform,
  onSwipe: direction => {
    const advance = mangaMode ? direction < 0 : direction > 0;
    if (advance) goToNextPage();
    else goToPreviousPage();
  },
  onTap: ratio => {
    if (!mangaMode) {
      if (ratio < 0.3) goToPreviousPage();
      else if (ratio > 0.7) goToNextPage();
    } else {
      if (ratio > 0.7) goToPreviousPage();
      else if (ratio < 0.3) goToNextPage();
    }
  }
});

// ------------------------------------------
// Interface
// ------------------------------------------

function setReaderLoading(message, ratio = null) {
  loadingText.textContent = message;
  loadingElement.hidden = false;
  pageImage.hidden = true;

  loadingBarWrap.hidden = ratio === null;
  loadingBar.style.width =
    ratio === null ? "0%" : `${Math.round(Math.min(1, ratio) * 100)}%`;
}

function showReaderError(message) {
  loadingElement.hidden = true;
  pageImage.hidden = true;

  errorElement.textContent = message;
  errorElement.hidden = false;
}

function hideReaderError() {
  errorElement.textContent = "";
  errorElement.hidden = true;
}

function updateReaderControls() {
  const total = pageEntries.length;
  const displayedPage = total ? currentPageIndex + 1 : 0;

  pageInput.value = String(displayedPage);
  pageInput.max = String(total || 1);
  totalPagesLabel.textContent = String(total);

  progressBar.style.width = total
    ? `${(displayedPage / total) * 100}%`
    : "0%";

  previousButton.disabled = displayedPage <= 1;
  nextButton.disabled = displayedPage >= total;
}

function updateReadingModeControl() {
  previousButton.textContent = mangaMode ? "›" : "‹";
  nextButton.textContent = mangaMode ? "‹" : "›";
  settingsButton.classList.toggle("is-active", mangaMode);
  settingsButton.setAttribute("aria-pressed", String(mangaMode));
} 

function openReadingSettings() {
  settingsOptions.forEach(option => { option.checked = (option.value === (mangaMode ? "rtl" : "ltr")); });
  settingsModal.hidden = false;
}

function closeReadingSettings() {
  settingsModal.hidden = true;
}

// ------------------------------------------
// Listagem das páginas dentro do arquivo
// ------------------------------------------

function collectCompressedImages(tree, parentPath = "", result = []) {
  if (!tree || typeof tree !== "object") return result;

  for (const [name, value] of Object.entries(tree)) {
    const path = parentPath ? `${parentPath}/${name}` : name;

    if (value && typeof value.extract === "function") {
      if (/\.(jpg|jpeg|png|webp|gif|bmp)$/i.test(path)) {
        result.push({ path, compressedFile: value });
      }

      continue;
    }

    if (value && typeof value === "object") {
      collectCompressedImages(value, path, result);
    }
  }

  return result;
}

// ------------------------------------------
// Cache de páginas
// ------------------------------------------

function revokeCachedPageUrls(keepIndex) {
  for (const [index, cachedValue] of pageUrlCache.entries()) {
    if (Math.abs(index - keepIndex) <= 1) continue;

    if (typeof cachedValue === "string") {
      URL.revokeObjectURL(cachedValue);
    }

    pageUrlCache.delete(index);
  }
}

async function getPageObjectURL(index) {
  if (pageUrlCache.has(index)) {
    return await pageUrlCache.get(index);
  }

  const extractionPromise = (async () => {
    const extractedFile = await pageEntries[index].compressedFile.extract();
    const objectURL = URL.createObjectURL(extractedFile);

    pageUrlCache.set(index, objectURL);

    if (Math.abs(index - currentPageIndex) > 1) {
      URL.revokeObjectURL(objectURL);
      pageUrlCache.delete(index);
    }

    return objectURL;
  })();

  pageUrlCache.set(index, extractionPromise);

  try {
    return await extractionPromise;
  } catch (error) {
    pageUrlCache.delete(index);
    throw error;
  }
}

async function prefetchNextPage(index) {
  const nextIndex = index + 1;

  if (nextIndex >= pageEntries.length || pageUrlCache.has(nextIndex)) return;

  try {
    await getPageObjectURL(nextIndex);
    revokeCachedPageUrls(currentPageIndex);
  } catch (error) {
    console.warn("Não foi possível antecipar a próxima página:", error);
  }
}

// ------------------------------------------
// Ajuste da página à área visível
// ------------------------------------------

function fitCbrPageToViewport() {
  if (!pageImage.naturalWidth || !pageImage.naturalHeight) return;

  const availableWidth = Math.max(1, viewport.clientWidth - 16);
  const availableHeight = Math.max(1, viewport.clientHeight - 16);

  const scale = Math.min(
    availableWidth / pageImage.naturalWidth,
    availableHeight / pageImage.naturalHeight
  );

  pageImage.style.width = `${Math.round(pageImage.naturalWidth * scale)}px`;
  pageImage.style.height = `${Math.round(pageImage.naturalHeight * scale)}px`;
}

// ------------------------------------------
// Mostrar página
// ------------------------------------------

async function showCbrPage(index, direction = 0) {
  if (index < 0 || index >= pageEntries.length) return;

  currentPageIndex = index;
  pageLoadToken += 1;

  const loadToken = pageLoadToken;

  hideReaderError();
  updateReaderControls();
  setReaderLoading(`Carregando página ${index + 1} de ${pageEntries.length}...`);

  gestures.reset();

  try {
    const objectURL = await getPageObjectURL(index);

    if (loadToken !== pageLoadToken) return;

    pageImage.src = objectURL;
    pageImage.alt = `Página ${index + 1} de ${currentFileName}`;

    // Aguarda as dimensões naturais para calcular o melhor encaixe.
    if (typeof pageImage.decode === "function") {
      await pageImage.decode();
    } else if (!pageImage.complete) {
      await new Promise((resolve, reject) => {
        pageImage.onload = resolve;
        pageImage.onerror = reject;
      });
    }

    if (loadToken !== pageLoadToken) return;

    fitCbrPageToViewport();

    pageImage.classList.remove("page-enter-from-left", "page-enter-from-right");
    void pageImage.offsetWidth;
    const visualDirection = mangaMode ? -direction : direction;
    pageImage.classList.add(
      visualDirection >= 0 ? "page-enter-from-right" : "page-enter-from-left"
    );

    pageImage.hidden = false;
    loadingElement.hidden = true;

    applyZoomTransform(1, 0, 0);

    revokeCachedPageUrls(index);
    updateReaderControls();

    if (session.onPageChange) {
      session.onPageChange(index + 1, pageEntries.length);
    }

    prefetchNextPage(index);
  } catch (error) {
    console.error("Erro ao extrair página do CBR:", error);

    if (loadToken === pageLoadToken) {
      showReaderError(
        "Não foi possível extrair esta página. Feche o leitor e tente abrir o volume novamente."
      );
    }
  }
}

// ------------------------------------------
// Resetar e fechar
// ------------------------------------------

function resetReaderState() {
  pageLoadToken += 1;

  if (fetchController) {
    fetchController.abort();
    fetchController = null;
  }

  pageImage.removeAttribute("src");
  pageImage.hidden = true;
  pageImage.classList.remove("page-enter-from-left", "page-enter-from-right");

  for (const cachedValue of pageUrlCache.values()) {
    if (typeof cachedValue === "string") {
      URL.revokeObjectURL(cachedValue);
    }
  }

  pageUrlCache.clear();

  activeArchive = null;
  pageEntries = [];
  currentPageIndex = 0;

  gestures.reset();
  hideReaderError();
  updateReaderControls();
}

export function closeCbrReader() {
  if (modal.hidden) return;

  const { onClose } = session;
  session = { onPageChange: null, onClose: null };

  resetReaderState();

  if (releaseFocusTrap) {
    releaseFocusTrap();
    releaseFocusTrap = null;
  }

  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
  }

  modal.hidden = true;
  document.body.classList.remove("reader-open");

  if (onClose) onClose();
}

// ------------------------------------------
// Abrir
// ------------------------------------------

export async function openCbrReader({
  file,
  title,
  startPage = 1,
  onPageChange = null,
  onClose = null
}) {
  if (!modal || !file) return;

  resetReaderState();
  updateReadingModeControl();

  session = { onPageChange, onClose };
  currentFileName = file.name;

  titleElement.textContent = title || "Leitor";

  const sizeText = formatFileSize(file.size);
  fileNameElement.textContent = sizeText
    ? `${file.name} · ${sizeText}`
    : file.name;

  downloadLink.href = getDownloadURL(file.path);
  downloadLink.download = file.name;

  modal.hidden = false;
  document.body.classList.add("reader-open");

  if (releaseFocusTrap) releaseFocusTrap();
  releaseFocusTrap = trapFocus(container, closeButton);

  setReaderLoading("Baixando o volume...", 0);
  updateReaderControls();

  const controller = new AbortController();
  fetchController = controller;

  try {
    const blob = await downloadWithProgress(getFileURL(file.path), {
      signal: controller.signal,
      expectedSize: file.size,
      onProgress: (received, total) => {
        if (total > 0) {
          setReaderLoading(
            `Baixando o volume... ${Math.round((received / total) * 100)}% ` +
            `(${formatFileSize(received)} de ${formatFileSize(total)})`,
            received / total
          );
        } else {
          setReaderLoading(
            `Baixando o volume... ${formatFileSize(received)}`,
            null
          );
        }
      }
    });

    if (controller.signal.aborted) return;

    if (!blob.size) {
      throw new Error("O arquivo baixado está vazio.");
    }

    setReaderLoading("Preparando o arquivo CBR...");

    const Archive = await loadArchive();

    if (controller.signal.aborted) return;

    const archiveFile = new File([blob], file.name, {
      type: blob.type || "application/x-rar-compressed"
    });

    const archive = await Archive.open(archiveFile);

    if (controller.signal.aborted) return;

    activeArchive = archive;

    setReaderLoading("Lendo a lista de páginas...");

    const fileTree = await activeArchive.getFilesObject();

    if (controller.signal.aborted) return;

    pageEntries = collectCompressedImages(fileTree);

    pageEntries.sort((a, b) =>
      a.path.localeCompare(b.path, "pt-BR", {
        numeric: true,
        sensitivity: "base"
      })
    );

    if (!pageEntries.length) {
      throw new Error(
        "Não encontrei imagens JPG, PNG, WEBP ou GIF dentro deste CBR."
      );
    }

    fileNameElement.textContent =
      `${file.name} · ${pageEntries.length} páginas`;

    const startIndex = Math.min(
      pageEntries.length - 1,
      Math.max(0, Math.floor(Number(startPage) || 1) - 1)
    );

    await showCbrPage(startIndex, 1);
  } catch (error) {
    if (error.name === "AbortError" || controller.signal.aborted) return;

    console.error("Erro ao abrir o CBR:", error);

    showReaderError(
      error.message || "Não foi possível abrir este arquivo CBR."
    );
  } finally {
    if (fetchController === controller) fetchController = null;
  }
}

// ------------------------------------------
// Navegação
// ------------------------------------------

function goToNextPage() {
  if (gestures.getZoom() > 1.05) return;

  if (currentPageIndex < pageEntries.length - 1) {
    showCbrPage(currentPageIndex + 1, 1);
  }
}

function goToPreviousPage() {
  if (gestures.getZoom() > 1.05) return;

  if (currentPageIndex > 0) {
    showCbrPage(currentPageIndex - 1, -1);
  }
}

// ------------------------------------------
// Controles
// ------------------------------------------

closeButton.addEventListener("click", closeCbrReader);
previousButton.addEventListener("click", goToPreviousPage);
nextButton.addEventListener("click", goToNextPage);

zoomOutButton.addEventListener("click", () => {
  gestures.setZoom(gestures.getZoom() - 0.2);
});

zoomInButton.addEventListener("click", () => {
  gestures.setZoom(gestures.getZoom() + 0.2);
});

pageInput.addEventListener("change", () => {
  const requestedPage = Number(pageInput.value);

  if (!Number.isFinite(requestedPage) || !pageEntries.length) return;

  const targetIndex = Math.min(
    pageEntries.length - 1,
    Math.max(0, Math.floor(requestedPage) - 1)
  );

  showCbrPage(targetIndex, targetIndex >= currentPageIndex ? 1 : -1);
});

settingsButton.addEventListener("click", openReadingSettings);
settingsCancel.addEventListener("click", closeReadingSettings);
settingsModal.addEventListener("click", event => {
  if (event.target === settingsModal) closeReadingSettings();
});
settingsApply.addEventListener("click", () => {
  const selected = settingsOptions.find(option => option.checked);
  if (!selected) return;
  mangaMode = selected.value === "rtl";
  localStorage.setItem(READING_MODE_KEY, mangaMode ? "rtl" : "ltr");
  updateReadingModeControl();
  closeReadingSettings();
});

fullscreenButton.addEventListener("click", async () => {
  try {
    if (!document.fullscreenElement) {
      await container.requestFullscreen();
    } else {
      await document.exitFullscreen();
    }
  } catch (error) {
    console.warn("Tela cheia não disponível:", error);
  }
});

modal.addEventListener("click", event => {
  if (event.target === modal) closeCbrReader();
});

document.addEventListener("keydown", event => {
  if (modal.hidden) return;

  if (event.key === "Escape") {
    closeCbrReader();
    return;
  }

  // Não rouba as setas enquanto a pessoa digita o número da página.
  if (event.target === pageInput) return;

  if (!mangaMode) {
    if (event.key === "ArrowRight") goToNextPage();
    if (event.key === "ArrowLeft") goToPreviousPage();
  } else {
    if (event.key === "ArrowRight") goToPreviousPage();
    if (event.key === "ArrowLeft") goToNextPage();
  }
});

// Recalcula o encaixe ao girar o celular ou redimensionar o leitor.
let cbrResizeTimer = null;
window.addEventListener("resize", () => {
  if (modal.hidden || !pageImage.naturalWidth) return;

  clearTimeout(cbrResizeTimer);
  cbrResizeTimer = setTimeout(() => {
    fitCbrPageToViewport();
    gestures.reset();
    applyZoomTransform(1, 0, 0);
  }, 120);
});
