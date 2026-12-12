// ==========================================
// LEITOR PDF — QuadrinhosGST
// Página única, zoom com resolução adaptativa, retomada de leitura.
// ==========================================

import { trapFocus } from "./utils.js";
import { createViewerGestures } from "./gestures.js";

const PDFJS_URL =
  "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs";
const PDFJS_WORKER_URL =
  "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs";

// O pdf.js só é baixado na primeira vez que alguém abre um PDF.
let pdfjsPromise = null;

function loadPdfJs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import(PDFJS_URL)
      .then(library => {
        library.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;
        return library;
      })
      .catch(error => {
        pdfjsPromise = null;
        throw error;
      });
  }

  return pdfjsPromise;
}

// ------------------------------------------
// Elementos
// ------------------------------------------

const $ = id => document.getElementById(id);

const modal = $("pdfReaderModal");
const container = $("pdfReaderContainer");
const viewport = $("pdfReaderViewport");
const pagesArea = $("pdfPages");

const titleElement = $("pdfReaderTitle");
const fileNameElement = $("pdfReaderFileName");
const loading = $("pdfReaderLoading");
const loadingText = $("pdfReaderLoadingText");
const loadingBarWrap = $("pdfReaderLoadingBarWrap");
const loadingBar = $("pdfReaderLoadingBar");
const errorElement = $("pdfReaderError");

const zoomLevel = $("pdfZoomLevel");
const progress = $("pdfReaderProgress");
const downloadButton = $("pdfDownload");

const closeButton = $("closePdfReader");
const zoomInButton = $("pdfZoomIn");
const zoomOutButton = $("pdfZoomOut");
const fullscreenButton = $("pdfFullscreen");
const previousButton = $("pdfPrevPage");
const nextButton = $("pdfNextPage");
const pageCounter = $("pdfPageCounter");
const settingsButton = $("pdfReadingSettingsBtn");
const settingsModal = $("pdfReadingSettings");
const settingsApply = $("pdfReadingApply");
const settingsCancel = $("pdfReadingCancel");
const settingsOptions = [...document.querySelectorAll('input[name="pdfReadingMode"]')];

// ------------------------------------------
// Estado
// ------------------------------------------

let pdfDocument = null;
let loadingTask = null;

let currentPage = 1;
let totalPages = 0;

let openToken = 0;
let pageRenderToken = 0;
let qualityRenderToken = 0;

let qualityRenderTimer = null;
let activeQualityTask = null;

let pageWrapper = null;
let pageCanvas = null;

let baseWidth = 0;
let baseHeight = 0;
let baseScale = 1;

let renderedQualityZoom = 1;

let releaseFocusTrap = null;
let session = { onPageChange: null, onClose: null };
const READING_MODE_KEY = "quadrinhosgst-reading-direction";
let mangaMode = localStorage.getItem(READING_MODE_KEY) === "rtl";

// ------------------------------------------
// Zoom e gestos
// ------------------------------------------

function applyTransform(zoom, translateX, translateY) {
  if (pageWrapper) {
    pageWrapper.style.transform =
      `translate3d(${translateX}px, ${translateY}px, 0) scale(${zoom})`;
  }

  zoomLevel.textContent = `${Math.round(zoom * 100)}%`;
}

const gestures = createViewerGestures({
  viewport,
  preventDefault: true,
  isActive: () => !modal.hidden && Boolean(pageWrapper),
  getBase: () => ({
    left: (viewport.clientWidth - baseWidth) / 2,
    top: (viewport.clientHeight - baseHeight) / 2
  }),
  apply: applyTransform,
  onSwipe: direction => {
    const pageDirection = mangaMode ? -direction : direction;
    goToPage(currentPage + pageDirection, pageDirection);
  },
  onTap: ratio => {
    if (!mangaMode) {
      if (ratio < 0.3) goToPage(currentPage - 1, -1);
      else if (ratio > 0.7) goToPage(currentPage + 1, 1);
    } else {
      if (ratio > 0.7) goToPage(currentPage - 1, -1);
      else if (ratio < 0.3) goToPage(currentPage + 1, 1);
    }
  },
  onGestureEnd: () => scheduleQualityRender()
});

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

function changeZoom(amount) {
  gestures.setZoom(gestures.getZoom() + amount);
  scheduleQualityRender();
}

// ------------------------------------------
// Navegação
// ------------------------------------------

function updateNavigation() {
  pageCounter.textContent = `${currentPage} / ${totalPages}`;

  previousButton.disabled = currentPage <= 1;
  nextButton.disabled = currentPage >= totalPages;

  progress.style.width = totalPages
    ? `${(currentPage / totalPages) * 100}%`
    : "0%";

  if (session.onPageChange && totalPages) {
    session.onPageChange(currentPage, totalPages);
  }
}

function cancelQualityRender() {
  qualityRenderToken++;
  clearTimeout(qualityRenderTimer);

  if (activeQualityTask) {
    try {
      activeQualityTask.cancel();
    } catch (_) {}

    activeQualityTask = null;
  }
}

async function goToPage(number, direction = 0) {
  if (!pdfDocument || number < 1 || number > totalPages) return;

  currentPage = number;

  cancelQualityRender();
  gestures.reset();

  await renderCurrentPage(direction);
}

// ------------------------------------------
// Renderizar página
// ------------------------------------------

function setLoading(message, ratio = null) {
  loading.hidden = false;
  loadingText.textContent = message;

  loadingBarWrap.hidden = ratio === null;
  loadingBar.style.width =
    ratio === null ? "0%" : `${Math.round(Math.min(1, ratio) * 100)}%`;
}

async function renderCurrentPage(direction = 0) {
  if (!pdfDocument) return;

  const token = ++pageRenderToken;

  setLoading(`Carregando página ${currentPage} de ${totalPages}...`);

  errorElement.hidden = true;
  pagesArea.innerHTML = "";

  pageWrapper = null;
  pageCanvas = null;
  renderedQualityZoom = 1;

  try {
    const page = await pdfDocument.getPage(currentPage);

    if (token !== pageRenderToken) return;

    // Ajusta cada página à área real do leitor, tanto na vertical
    // quanto na horizontal. Não impõe um limite arbitrário de 1.5x:
    // páginas menores também podem ocupar toda a área disponível.
    const availableWidth = Math.max(1, viewport.clientWidth - 24);
    const availableHeight = Math.max(1, viewport.clientHeight - 24);

    const originalViewport = page.getViewport({ scale: 1 });

    const scale = Math.min(
      availableWidth / originalViewport.width,
      availableHeight / originalViewport.height
    );

    baseScale = scale;

    const pageViewport = page.getViewport({ scale });

    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");

    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.floor(pageViewport.width * pixelRatio);
    canvas.height = Math.floor(pageViewport.height * pixelRatio);
    canvas.style.width = `${pageViewport.width}px`;
    canvas.style.height = `${pageViewport.height}px`;
    canvas.className = "pdf-page";

    const wrapper = document.createElement("div");

    wrapper.className = "pdf-page-wrapper";
    wrapper.style.width = `${pageViewport.width}px`;
    wrapper.style.height = `${pageViewport.height}px`;

    baseWidth = pageViewport.width;
    baseHeight = pageViewport.height;

    wrapper.style.setProperty("--pdf-page-width", `${baseWidth}px`);
    wrapper.style.setProperty("--pdf-page-height", `${baseHeight}px`);

    wrapper.appendChild(canvas);
    pagesArea.appendChild(wrapper);

    pageWrapper = wrapper;
    pageCanvas = canvas;

    gestures.reset();

    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);

    await page.render({
      canvasContext: context,
      viewport: pageViewport
    }).promise;

    if (token !== pageRenderToken) return;

    loading.hidden = true;

    wrapper.classList.remove("pdf-enter-from-left", "pdf-enter-from-right");
    void wrapper.offsetWidth;
    const visualDirection = mangaMode ? -direction : direction;
    wrapper.classList.add(
      visualDirection < 0 ? "pdf-enter-from-left" : "pdf-enter-from-right"
    );

    updateNavigation();
  } catch (error) {
    if (token !== pageRenderToken) return;

    console.error("Erro ao renderizar PDF:", error);

    loading.hidden = true;
    errorElement.textContent = "Não foi possível carregar esta página.";
    errorElement.hidden = false;
  }
}

// ------------------------------------------
// Renderização adaptativa (nitidez ao ampliar)
// ------------------------------------------

async function refreshPageQuality() {
  if (!pdfDocument || !pageWrapper || !pageCanvas) return;

  const zoom = gestures.getZoom();

  if (zoom <= 1.05) return;

  // Não renderiza novamente se a qualidade já for suficiente.
  if (zoom <= renderedQualityZoom + 0.15) return;

  const token = ++qualityRenderToken;
  const pageNumber = currentPage;
  const zoomAtRender = zoom;

  try {
    const page = await pdfDocument.getPage(pageNumber);

    if (
      token !== qualityRenderToken ||
      pageNumber !== currentPage ||
      !pageWrapper
    ) {
      return;
    }

    const quality = Math.min(3, zoomAtRender);

    const highViewport = page.getViewport({ scale: baseScale * quality });

    // Limite de memória: 12 milhões de pixels.
    const maxPixels = 12000000;

    const deviceRatio = Math.min(window.devicePixelRatio || 1, 1.5);

    const pixelRatio = Math.min(
      deviceRatio,
      Math.sqrt(maxPixels / (highViewport.width * highViewport.height))
    );

    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");

    canvas.width = Math.max(1, Math.floor(highViewport.width * pixelRatio));
    canvas.height = Math.max(1, Math.floor(highViewport.height * pixelRatio));

    // Mantém as dimensões visuais originais.
    canvas.style.width = `${baseWidth}px`;
    canvas.style.height = `${baseHeight}px`;
    canvas.className = "pdf-page";

    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);

    activeQualityTask = page.render({
      canvasContext: context,
      viewport: highViewport
    });

    await activeQualityTask.promise;

    if (
      token !== qualityRenderToken ||
      pageNumber !== currentPage ||
      !pageWrapper ||
      gestures.getZoom() <= 1.05
    ) {
      return;
    }

    // Troca o canvas sem alterar o zoom ou a posição.
    pageCanvas.replaceWith(canvas);
    pageCanvas = canvas;

    renderedQualityZoom = zoomAtRender;
  } catch (error) {
    if (
      error.name !== "RenderingCancelledException" &&
      token === qualityRenderToken
    ) {
      console.warn("Não foi possível melhorar a resolução:", error);
    }
  } finally {
    activeQualityTask = null;
  }
}

function scheduleQualityRender() {
  clearTimeout(qualityRenderTimer);

  const zoom = gestures.getZoom();

  if (zoom <= 1.05) return;
  if (zoom <= renderedQualityZoom + 0.15) return;

  qualityRenderTimer = setTimeout(refreshPageQuality, 300);
}

// ------------------------------------------
// Abrir e fechar
// ------------------------------------------

function teardown() {
  openToken++;
  pageRenderToken++;

  cancelQualityRender();

  if (loadingTask) {
    loadingTask.destroy().catch(() => {});
    loadingTask = null;
  }

  pdfDocument = null;

  totalPages = 0;
  currentPage = 1;
  renderedQualityZoom = 1;

  pageWrapper = null;
  pageCanvas = null;

  baseWidth = 0;
  baseHeight = 0;
  baseScale = 1;

  pagesArea.innerHTML = "";
  gestures.reset();

  progress.style.width = "0%";
  pageCounter.textContent = "0 / 0";

  if (releaseFocusTrap) {
    releaseFocusTrap();
    releaseFocusTrap = null;
  }

  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
  }

  modal.hidden = true;
  document.body.classList.remove("reader-open");

  session = { onPageChange: null, onClose: null };
}

export function closePdfReader() {
  if (modal.hidden) return;

  const { onClose } = session;

  teardown();

  if (onClose) onClose();
}

export async function openPdfReader({
  url,
  title,
  fileName,
  downloadUrl,
  startPage = 1,
  onPageChange = null,
  onClose = null
}) {
  if (!modal || !url) return;

  teardown();
  updateReadingModeControl();

  const token = openToken;

  session = { onPageChange, onClose };

  titleElement.textContent = title || "Leitor PDF";
  fileNameElement.textContent = fileName || "Arquivo PDF";

  downloadButton.href = downloadUrl || url;
  downloadButton.download = fileName || "documento.pdf";

  errorElement.hidden = true;
  setLoading("Carregando PDF...");

  modal.hidden = false;
  document.body.classList.add("reader-open");

  releaseFocusTrap = trapFocus(container, closeButton);

  try {
    const pdfjsLibrary = await loadPdfJs();

    if (token !== openToken) return;

    loadingTask = pdfjsLibrary.getDocument({ url, withCredentials: false });

    loadingTask.onProgress = ({ loaded, total }) => {
      if (token !== openToken || !total) return;

      setLoading(
        `Carregando PDF... ${Math.round((loaded / total) * 100)}%`,
        loaded / total
      );
    };

    const documentLoaded = await loadingTask.promise;

    if (token !== openToken) {
      documentLoaded.destroy();
      return;
    }

    pdfDocument = documentLoaded;
    totalPages = pdfDocument.numPages;

    currentPage = Math.min(
      totalPages,
      Math.max(1, Math.floor(Number(startPage) || 1))
    );

    await renderCurrentPage(0);
  } catch (error) {
    if (token !== openToken) return;

    console.error("Erro ao abrir PDF:", error);

    loading.hidden = true;

    errorElement.textContent =
      "Não foi possível abrir este PDF. Verifique sua conexão e tente novamente.";
    errorElement.hidden = false;
  }
}

// ------------------------------------------
// Controles
// ------------------------------------------

closeButton.addEventListener("click", closePdfReader);

previousButton.addEventListener("click", () => {
  goToPage(currentPage - 1, -1);
});

nextButton.addEventListener("click", () => {
  goToPage(currentPage + 1, 1);
});

zoomInButton.addEventListener("click", () => changeZoom(0.2));
zoomOutButton.addEventListener("click", () => changeZoom(-0.2));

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
  if (event.target === modal) closePdfReader();
});

document.addEventListener("keydown", event => {
  if (modal.hidden) return;

  if (event.key === "Escape") {
    closePdfReader();
    return;
  }

  if (gestures.getZoom() > 1.05) return;

  if (!mangaMode) {
    if (event.key === "ArrowRight") goToPage(currentPage + 1, 1);
    if (event.key === "ArrowLeft") goToPage(currentPage - 1, -1);
  } else {
    if (event.key === "ArrowRight") goToPage(currentPage - 1, -1);
    if (event.key === "ArrowLeft") goToPage(currentPage + 1, 1);
  }
});

// Recalcula o tamanho-base quando a orientação ou a área do leitor mudar.
let pdfResizeTimer = null;
window.addEventListener("resize", () => {
  if (modal.hidden || !pdfDocument) return;

  clearTimeout(pdfResizeTimer);
  pdfResizeTimer = setTimeout(() => {
    cancelQualityRender();
    renderCurrentPage(0);
  }, 150);
});
