
import * as pdfjsLib from "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs";

pdfjsLib.GlobalWorkerOptions.workerSrc =
  "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs";

// ==========================================
// ELEMENTOS
// ==========================================

const modal = document.getElementById("pdfReaderModal");
const container = document.getElementById("pdfReaderContainer");
const viewport = document.getElementById("pdfReaderViewport");
const pagesArea = document.getElementById("pdfPages");

const titleElement = document.getElementById("pdfReaderTitle");
const fileNameElement = document.getElementById("pdfReaderFileName");
const loading = document.getElementById("pdfReaderLoading");
const loadingText = document.getElementById("pdfReaderLoadingText");
const errorElement = document.getElementById("pdfReaderError");

const zoomLevel = document.getElementById("pdfZoomLevel");
const progress = document.getElementById("pdfReaderProgress");
const downloadButton = document.getElementById("pdfDownload");

const closeButton = document.getElementById("closePdfReader");
const zoomInButton = document.getElementById("pdfZoomIn");
const zoomOutButton = document.getElementById("pdfZoomOut");
const fullscreenButton = document.getElementById("pdfFullscreen");

// ==========================================
// ESTADO
// ==========================================

let pdfDocument = null;
let loadingTask = null;

let currentPage = 1;
let totalPages = 0;
let currentZoom = 1;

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

let translateX = 0;
let translateY = 0;

const activePointers = new Map();

let swipeStart = null;
let pinchStartDistance = 0;
let pinchStartZoom = 1;

let pinchAnchorX = 0;
let pinchAnchorY = 0;

let pinchBaseLeft = 0;
let pinchBaseTop = 0;

let isPinching = false;
let panLastPoint = null;

// ==========================================
// NAVEGAÇÃO
// ==========================================

const toolbar = document.querySelector(".pdf-reader-toolbar");

const previousButton = document.createElement("button");
previousButton.type = "button";
previousButton.textContent = "‹";
previousButton.setAttribute("aria-label", "Página anterior");

const nextButton = document.createElement("button");
nextButton.type = "button";
nextButton.textContent = "›";
nextButton.setAttribute("aria-label", "Próxima página");

const pageCounter = document.createElement("span");

pageCounter.style.color = "var(--text)";
pageCounter.style.fontSize = "12px";
pageCounter.style.minWidth = "65px";
pageCounter.style.textAlign = "center";

if (toolbar && zoomLevel) {
  toolbar.insertBefore(previousButton, toolbar.firstChild);
  toolbar.insertBefore(pageCounter, zoomLevel);
  toolbar.insertBefore(nextButton, zoomLevel);
}

function updateNavigation() {
  if (pageCounter) {
    pageCounter.textContent = `${currentPage} / ${totalPages}`;
  }

  previousButton.disabled = currentPage <= 1;
  nextButton.disabled = currentPage >= totalPages;

  previousButton.style.opacity =
    currentPage <= 1 ? "0.4" : "1";

  nextButton.style.opacity =
    currentPage >= totalPages ? "0.4" : "1";

  if (progress) {
    progress.style.width = totalPages
      ? `${(currentPage / totalPages) * 100}%`
      : "0%";
  }
}

async function goToPage(number, direction = 0) {
  if (!pdfDocument || number < 1 || number > totalPages) return;

  currentPage = number;

  qualityRenderToken++;
  clearTimeout(qualityRenderTimer);

  if (activeQualityTask) {
    try {
      activeQualityTask.cancel();
    } catch (_) {}
  }

  resetZoom();

  await renderCurrentPage(direction);
}

previousButton.addEventListener("click", () => {
  goToPage(currentPage - 1, -1);
});

nextButton.addEventListener("click", () => {
  goToPage(currentPage + 1, 1);
});

// ==========================================
// ZOOM E TRANSFORMAÇÃO
// ==========================================

function applyTransform() {
  if (!pageWrapper) return;

  pageWrapper.style.transform =
    `translate3d(${translateX}px, ${translateY}px, 0) scale(${currentZoom})`;

  if (zoomLevel) {
    zoomLevel.textContent =
      `${Math.round(currentZoom * 100)}%`;
  }
}

function resetZoom() {
  currentZoom = 1;

  translateX = 0;
  translateY = 0;

  applyTransform();

  if (viewport) {
    viewport.scrollLeft = 0;
    viewport.scrollTop = 0;
  }
}

function changeZoom(amount) {
  setZoom(currentZoom + amount);
  scheduleQualityRender();
}

function setZoom(value, focalPoint = null) {
  if (!pageWrapper || !viewport) return;

  const nextZoom = Math.min(3, Math.max(1, value));

  const baseLeft = (viewport.clientWidth - baseWidth) / 2;
  const baseTop = (viewport.clientHeight - baseHeight) / 2;

  const anchor = focalPoint || {
    x: viewport.clientWidth / 2,
    y: viewport.clientHeight / 2
  };

  if (nextZoom === 1) {
    resetZoom();
    return;
  }

  const imageX =
    (anchor.x - baseLeft - translateX) / currentZoom;

  const imageY =
    (anchor.y - baseTop - translateY) / currentZoom;

  currentZoom = nextZoom;

  translateX =
    anchor.x - baseLeft - imageX * currentZoom;

  translateY =
    anchor.y - baseTop - imageY * currentZoom;

  applyTransform();
}

// ==========================================
// GESTOS
// ==========================================

function distanceBetween(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function beginPinch(points) {
  if (points.length < 2) return;

  const first = points[0];
  const second = points[1];

  const baseLeft = (viewport.clientWidth - baseWidth) / 2;
  const baseTop = (viewport.clientHeight - baseHeight) / 2;

  pinchStartDistance = distanceBetween(first, second);
  pinchStartZoom = currentZoom;

  const rect = viewport.getBoundingClientRect();

  const middleX =
    ((first.x + second.x) / 2) - rect.left;

  const middleY =
    ((first.y + second.y) / 2) - rect.top;

  pinchBaseLeft = baseLeft;
  pinchBaseTop = baseTop;

  pinchAnchorX =
    (middleX - baseLeft - translateX) / currentZoom;

  pinchAnchorY =
    (middleY - baseTop - translateY) / currentZoom;

  isPinching = pinchStartDistance > 0;
  panLastPoint = null;
}

function updatePinch(points) {
  if (!isPinching || points.length < 2) return;

  const first = points[0];
  const second = points[1];

  const rect = viewport.getBoundingClientRect();

  const middleX =
    ((first.x + second.x) / 2) - rect.left;

  const middleY =
    ((first.y + second.y) / 2) - rect.top;

  const distance = distanceBetween(first, second);

  currentZoom = Math.min(
    3,
    Math.max(
      1,
      pinchStartZoom * distance / pinchStartDistance
    )
  );

  translateX =
    middleX - pinchBaseLeft - pinchAnchorX * currentZoom;

  translateY =
    middleY - pinchBaseTop - pinchAnchorY * currentZoom;

  if (currentZoom <= 1) {
    translateX = 0;
    translateY = 0;
  }

  applyTransform();
}

function handlePointerDown(event) {
  if (modal.hidden || !pageWrapper) return;

  if (
    event.pointerType === "mouse" &&
    event.button !== 0
  ) {
    return;
  }

  event.preventDefault();

  try {
    viewport.setPointerCapture(event.pointerId);
  } catch (_) {}

  activePointers.set(event.pointerId, {
    x: event.clientX,
    y: event.clientY
  });

  if (activePointers.size === 1) {
    swipeStart = {
      x: event.clientX,
      y: event.clientY,
      time: Date.now()
    };

    panLastPoint = {
      x: event.clientX,
      y: event.clientY
    };

    isPinching = false;
  }

  if (activePointers.size === 2) {
    beginPinch(
      Array.from(activePointers.values()).slice(0, 2)
    );
  }
}

function handlePointerMove(event) {
  if (!activePointers.has(event.pointerId)) return;

  event.preventDefault();

  activePointers.set(event.pointerId, {
    x: event.clientX,
    y: event.clientY
  });

  if (activePointers.size >= 2) {
    const points =
      Array.from(activePointers.values()).slice(0, 2);

    if (!isPinching) beginPinch(points);

    updatePinch(points);
    return;
  }

  // Arrastar a página ampliada.
  if (currentZoom > 1.05 && panLastPoint) {
    translateX += event.clientX - panLastPoint.x;
    translateY += event.clientY - panLastPoint.y;

    panLastPoint = {
      x: event.clientX,
      y: event.clientY
    };

    applyTransform();
  }
}

function handlePointerUp(event) {
  if (!activePointers.has(event.pointerId)) return;

  const start = swipeStart;
  const wasSingle = activePointers.size === 1;

  activePointers.delete(event.pointerId);

  // Passagem lateral de páginas.
  if (
    wasSingle &&
    start &&
    !isPinching &&
    currentZoom <= 1.05
  ) {
    const deltaX = event.clientX - start.x;
    const deltaY = event.clientY - start.y;

    if (
      Math.abs(deltaX) > 45 &&
      Math.abs(deltaX) > Math.abs(deltaY) * 1.2
    ) {
      if (deltaX < 0) {
        goToPage(currentPage + 1, 1);
      } else {
        goToPage(currentPage - 1, -1);
      }
    }
  }

  if (activePointers.size === 0) {
    swipeStart = null;
    panLastPoint = null;
    isPinching = false;
    pinchStartDistance = 0;

    scheduleQualityRender();

  } else if (activePointers.size === 1) {
    const remaining =
      Array.from(activePointers.values())[0];

    panLastPoint = {
      x: remaining.x,
      y: remaining.y
    };

    swipeStart = null;
    isPinching = false;
    pinchStartDistance = 0;
  }
}

viewport?.addEventListener("pointerdown", handlePointerDown);
viewport?.addEventListener("pointermove", handlePointerMove);
viewport?.addEventListener("pointerup", handlePointerUp);
viewport?.addEventListener("pointercancel", handlePointerUp);

// ==========================================
// RENDERIZAR PÁGINA
// ==========================================

async function renderCurrentPage(direction = 0) {
  if (!pdfDocument) return;

  const token = ++pageRenderToken;

  loading.hidden = false;

  loadingText.textContent =
    `Carregando página ${currentPage} de ${totalPages}...`;

  errorElement.hidden = true;

  pagesArea.innerHTML = "";

  pageWrapper = null;
  pageCanvas = null;

  renderedQualityZoom = 1;

  try {
    const page = await pdfDocument.getPage(currentPage);

    if (token !== pageRenderToken) return;

    const availableWidth =
      Math.max(280, viewport.clientWidth - 24);

    const availableHeight =
      Math.max(300, viewport.clientHeight - 20);

    const originalViewport =
      page.getViewport({ scale: 1 });

    const scale = Math.min(
      1.5,
      availableWidth / originalViewport.width,
      availableHeight / originalViewport.height
    );

    baseScale = scale;

    const pageViewport =
      page.getViewport({ scale });

    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");

    const pixelRatio = Math.min(
      window.devicePixelRatio || 1,
      2
    );

    canvas.width =
      Math.floor(pageViewport.width * pixelRatio);

    canvas.height =
      Math.floor(pageViewport.height * pixelRatio);

    canvas.style.width =
      `${pageViewport.width}px`;

    canvas.style.height =
      `${pageViewport.height}px`;

    canvas.className = "pdf-page";

    const wrapper = document.createElement("div");

    wrapper.className = "pdf-page-wrapper";

    wrapper.style.width =
      `${pageViewport.width}px`;

    wrapper.style.height =
      `${pageViewport.height}px`;

    baseWidth = pageViewport.width;
    baseHeight = pageViewport.height;

    wrapper.style.setProperty(
      "--pdf-page-width",
      `${baseWidth}px`
    );

    wrapper.style.setProperty(
      "--pdf-page-height",
      `${baseHeight}px`
    );

    wrapper.appendChild(canvas);
    pagesArea.appendChild(wrapper);

    pageWrapper = wrapper;
    pageCanvas = canvas;

    translateX = 0;
    translateY = 0;
    currentZoom = 1;

    applyTransform();

    context.setTransform(
      pixelRatio,
      0,
      0,
      pixelRatio,
      0,
      0
    );

    await page.render({
      canvasContext: context,
      viewport: pageViewport
    }).promise;

    if (token !== pageRenderToken) return;

    loading.hidden = true;

    wrapper.classList.remove(
      "pdf-enter-from-left",
      "pdf-enter-from-right"
    );

    void wrapper.offsetWidth;

    wrapper.classList.add(
      direction < 0
        ? "pdf-enter-from-left"
        : "pdf-enter-from-right"
    );

    updateNavigation();

  } catch (error) {
    if (token !== pageRenderToken) return;

    console.error("Erro ao renderizar PDF:", error);

    loading.hidden = true;

    errorElement.textContent =
      "Não foi possível carregar esta página.";

    errorElement.hidden = false;
  }
}

// ==========================================
// RENDERIZAÇÃO ADAPTATIVA
// ==========================================

async function refreshPageQuality() {
  if (!pdfDocument || !pageWrapper || !pageCanvas) return;

  if (currentZoom <= 1.05) return;

  // Não renderiza novamente se a qualidade já for suficiente.
  if (currentZoom <= renderedQualityZoom + 0.15) return;

  const token = ++qualityRenderToken;
  const pageNumber = currentPage;
  const zoomAtRender = currentZoom;

  try {
    const page = await pdfDocument.getPage(pageNumber);

    if (
      token !== qualityRenderToken ||
      pageNumber !== currentPage ||
      !pageWrapper
    ) {
      return;
    }

    // Aumenta a resolução proporcionalmente ao zoom.
    const quality = Math.min(3, zoomAtRender);

    const highViewport = page.getViewport({
      scale: baseScale * quality
    });

    // Limite de memória: 12 milhões de pixels.
    const maxPixels = 12000000;

    const deviceRatio = Math.min(
      window.devicePixelRatio || 1,
      1.5
    );

    const pixelRatio = Math.min(
      deviceRatio,
      Math.sqrt(
        maxPixels /
        (highViewport.width * highViewport.height)
      )
    );

    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");

    canvas.width =
      Math.max(1, Math.floor(highViewport.width * pixelRatio));

    canvas.height =
      Math.max(1, Math.floor(highViewport.height * pixelRatio));

    // Mantém as dimensões visuais originais.
    canvas.style.width = `${baseWidth}px`;
    canvas.style.height = `${baseHeight}px`;

    canvas.className = "pdf-page";

    context.setTransform(
      pixelRatio,
      0,
      0,
      pixelRatio,
      0,
      0
    );

    activeQualityTask = page.render({
      canvasContext: context,
      viewport: highViewport
    });

    await activeQualityTask.promise;

    if (
      token !== qualityRenderToken ||
      pageNumber !== currentPage ||
      !pageWrapper ||
      currentZoom <= 1.05
    ) {
      return;
    }

    // Troca o canvas sem alterar o zoom ou a posição.
    pageCanvas.replaceWith(canvas);

    pageCanvas = canvas;

    renderedQualityZoom = zoomAtRender;

    applyTransform();

  } catch (error) {
    if (
      error.name !== "RenderingCancelledException" &&
      token === qualityRenderToken
    ) {
      console.warn(
        "Não foi possível melhorar a resolução:",
        error
      );
    }

  } finally {
    activeQualityTask = null;
  }
}

function scheduleQualityRender() {
  clearTimeout(qualityRenderTimer);

  if (currentZoom <= 1.05) return;

  if (currentZoom <= renderedQualityZoom + 0.15) return;

  qualityRenderTimer = setTimeout(() => {
    refreshPageQuality();
  }, 300);
}

// ==========================================
// ABRIR PDF
// ==========================================

export async function openPdfReader({
  url,
  title,
  fileName,
  downloadUrl
}) {
  if (!modal || !url) return;

  closePdfReader();

  currentPage = 1;
  totalPages = 0;
  currentZoom = 1;

  titleElement.textContent =
    title || "Leitor PDF";

  fileNameElement.textContent =
    fileName || "Arquivo PDF";

  downloadButton.href = downloadUrl || url;

  downloadButton.download =
    fileName || "documento.pdf";

  errorElement.hidden = true;
  loading.hidden = false;

  loadingText.textContent = "Carregando PDF...";

  modal.hidden = false;

  document.body.classList.add("reader-open");

  try {
    loadingTask = pdfjsLib.getDocument({
      url,
      withCredentials: false
    });

    pdfDocument = await loadingTask.promise;

    totalPages = pdfDocument.numPages;

    await renderCurrentPage(0);

  } catch (error) {
    console.error("Erro ao abrir PDF:", error);

    loading.hidden = true;

    errorElement.textContent =
      "Não foi possível abrir este PDF. Verifique sua conexão e tente novamente.";

    errorElement.hidden = false;
  }
}

// ==========================================
// FECHAR PDF
// ==========================================

export function closePdfReader() {
  pageRenderToken++;
  qualityRenderToken++;

  clearTimeout(qualityRenderTimer);

  if (activeQualityTask) {
    try {
      activeQualityTask.cancel();
    } catch (_) {}

    activeQualityTask = null;
  }

  if (loadingTask) {
    loadingTask.destroy().catch(() => {});
    loadingTask = null;
  }

  pdfDocument = null;

  totalPages = 0;
  currentPage = 1;
  currentZoom = 1;

  renderedQualityZoom = 1;

  activePointers.clear();

  swipeStart = null;
  panLastPoint = null;
  isPinching = false;
  pinchStartDistance = 0;

  pageWrapper = null;
  pageCanvas = null;

  baseWidth = 0;
  baseHeight = 0;
  baseScale = 1;

  translateX = 0;
  translateY = 0;

  if (pagesArea) {
    pagesArea.innerHTML = "";
  }

  if (modal) {
    modal.hidden = true;
  }

  document.body.classList.remove("reader-open");

  if (progress) {
    progress.style.width = "0%";
  }

  if (pageCounter) {
    pageCounter.textContent = "0 / 0";
  }
}

// ==========================================
// CONTROLES
// ==========================================

closeButton?.addEventListener(
  "click",
  closePdfReader
);

zoomInButton?.addEventListener(
  "click",
  () => changeZoom(0.2)
);

zoomOutButton?.addEventListener(
  "click",
  () => changeZoom(-0.2)
);

fullscreenButton?.addEventListener(
  "click",
  async () => {
    try {
      if (!document.fullscreenElement) {
        await container.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch (error) {
      console.warn(
        "Tela cheia não disponível:",
        error
      );
    }
  }
);

modal?.addEventListener("click", event => {
  if (event.target === modal) {
    closePdfReader();
  }
});

document.addEventListener("keydown", event => {
  if (!modal || modal.hidden) return;

  if (event.key === "Escape") {
    closePdfReader();
  }

  if (
    event.key === "ArrowRight" &&
    currentZoom <= 1.05
  ) {
    goToPage(currentPage + 1, 1);
  }

  if (
    event.key === "ArrowLeft" &&
    currentZoom <= 1.05
  ) {
    goToPage(currentPage - 1, -1);
  }
});
