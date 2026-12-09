import * as pdfjsLib from "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs";

pdfjsLib.GlobalWorkerOptions.workerSrc =
  "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs";

// ==========================================
// ELEMENTOS DO LEITOR PDF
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

let pdfDocument = null;
let renderObserver = null;
let currentZoom = 1;
let pageElements = [];
let loadingTask = null;

// ==========================================
// ZOOM
// ==========================================

function updateZoom() {
  if (zoomLevel) {
    zoomLevel.textContent = `${Math.round(currentZoom * 100)}%`;
  }

  pageElements.forEach(page => {
    const canvas = page.querySelector("canvas");
    const baseWidth = Number(page.dataset.baseWidth);

    if (canvas && baseWidth) {
      canvas.style.width = `${baseWidth * currentZoom}px`;
    }
  });
}

function changeZoom(amount) {
  currentZoom = Math.min(2.5, Math.max(0.7, currentZoom + amount));
  updateZoom();
}

// ==========================================
// PROGRESSO DA LEITURA
// ==========================================

function updateProgress() {
  if (!viewport || !progress) return;

  const availableScroll =
    viewport.scrollHeight - viewport.clientHeight;

  const percentage = availableScroll > 0
    ? (viewport.scrollTop / availableScroll) * 100
    : 0;

  progress.style.width = `${percentage}%`;
}

// ==========================================
// RENDERIZAÇÃO DAS PÁGINAS
// ==========================================

async function renderPage(pageNumber, wrapper) {
  if (!pdfDocument || wrapper.dataset.rendered === "true") return;

  wrapper.dataset.rendered = "loading";

  try {
    const page = await pdfDocument.getPage(pageNumber);

    const availableWidth = Math.max(280, viewport.clientWidth - 24);
    const originalViewport = page.getViewport({ scale: 1 });

    const scale = Math.min(
      1.5,
      availableWidth / originalViewport.width
    );

    const pageViewport = page.getViewport({ scale });

    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");

    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.floor(pageViewport.width * pixelRatio);
    canvas.height = Math.floor(pageViewport.height * pixelRatio);

    canvas.style.width = `${pageViewport.width}px`;
    canvas.style.height = `${pageViewport.height}px`;
    canvas.className = "pdf-page";

    wrapper.dataset.baseWidth = String(pageViewport.width);
    wrapper.style.width = `${pageViewport.width}px`;
    wrapper.style.height = `${pageViewport.height}px`;

    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);

    await page.render({
      canvasContext: context,
      viewport: pageViewport
    }).promise;

    wrapper.replaceChildren(canvas);
    wrapper.dataset.rendered = "true";

    updateZoom();

  } catch (error) {
    console.error(`Erro ao renderizar página ${pageNumber}:`, error);
    wrapper.dataset.rendered = "error";
    wrapper.textContent = `Não foi possível carregar a página ${pageNumber}.`;
  }
}

function preparePages(totalPages) {
  pagesArea.innerHTML = "";
  pageElements = [];

  if (renderObserver) {
    renderObserver.disconnect();
  }

  renderObserver = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        const wrapper = entry.target;
        const pageNumber = Number(wrapper.dataset.page);

        renderPage(pageNumber, wrapper);
        renderObserver.unobserve(wrapper);
      }
    });
  }, {
    root: viewport,
    rootMargin: "700px 0px"
  });

  for (let number = 1; number <= totalPages; number++) {
    const wrapper = document.createElement("div");

    wrapper.className = "pdf-page-wrapper";
    wrapper.dataset.page = String(number);
    wrapper.dataset.rendered = "false";
    wrapper.textContent = `Preparando página ${number}...`;

    pagesArea.appendChild(wrapper);
    pageElements.push(wrapper);

    renderObserver.observe(wrapper);
  }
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

  currentZoom = 1;
  pageElements = [];

  titleElement.textContent = title || "Leitor PDF";
  fileNameElement.textContent = fileName || "Arquivo PDF";

  downloadButton.href = downloadUrl || url;
  downloadButton.download = fileName || "documento.pdf";

  pagesArea.innerHTML = "";
  errorElement.hidden = true;
  loading.hidden = false;
  loadingText.textContent = "Carregando PDF...";
  progress.style.width = "0%";

  updateZoom();

  modal.hidden = false;
  document.body.classList.add("reader-open");

  try {
    loadingTask = pdfjsLib.getDocument({
      url,
      withCredentials: false
    });

    pdfDocument = await loadingTask.promise;

    loadingText.textContent =
      `Preparando ${pdfDocument.numPages} páginas...`;

    preparePages(pdfDocument.numPages);

    loading.hidden = true;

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
  if (renderObserver) {
    renderObserver.disconnect();
    renderObserver = null;
  }

  if (loadingTask) {
    loadingTask.destroy().catch(() => {});
    loadingTask = null;
  }

  if (pdfDocument) {
    pdfDocument.destroy().catch(() => {});
    pdfDocument = null;
  }

  if (pagesArea) pagesArea.innerHTML = "";

  pageElements = [];

  if (modal) modal.hidden = true;

  document.body.classList.remove("reader-open");
}

// ==========================================
// CONTROLES
// ==========================================

closeButton?.addEventListener("click", closePdfReader);

zoomInButton?.addEventListener("click", () => changeZoom(0.2));

zoomOutButton?.addEventListener("click", () => changeZoom(-0.2));

viewport?.addEventListener("scroll", updateProgress);

fullscreenButton?.addEventListener("click", async () => {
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
});
