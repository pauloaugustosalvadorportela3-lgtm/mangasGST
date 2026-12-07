/* ==========================================
   MANGASGST — JAVASCRIPT COMPLETO
   Supabase + Catálogo + Leitor Vertical
   Zoom por pinça com ponto focal
========================================== */

// CONFIGURAÇÃO SUPABASE
const SUPABASE_URL = "https://nrupuekyejolokhyffln.supabase.co";
const SUPABASE_KEY = "sb_publishable_YirVPPQVVxNnrOvyloaiKQ_lTACszqI";
const BUCKET = "mangas";

// ELEMENTOS
const volumeGrid = document.getElementById("volumeGrid");
const readerModal = document.getElementById("readerModal");
const readerViewport = document.getElementById("readerViewport");
const readerTitle = document.getElementById("readerTitle");
const readerFileName = document.getElementById("readerFileName");
const currentPageInput = document.getElementById("currentPage");
const totalPages = document.getElementById("totalPages");
const readerProgress = document.getElementById("readerProgress");
const zoomLevel = document.getElementById("zoomLevel");
const downloadButton = document.getElementById("downloadButton");

// ESTADO
let mangaFiles = [];
let activeWork = null;
let currentPdf = null;
let pdfLoadingTask = null;
let currentVolume = null;
let currentPage = 1;
let verticalZoom = 1;
let pageObserver = null;
let loadingVersion = 0;

// ESTADO DO GESTO DE PINÇA
let focalPinchDistance = 0;
let focalPinchZoom = 1;
let focalFocusX = 0;
let focalFocusY = 0;
let focalContentX = 0;
let focalContentY = 0;


// ==========================================
// CARREGAR PDF.JS
// ==========================================

function loadPdfJs() {
  return new Promise((resolve, reject) => {
    if (window.pdfjsLib) {
      resolve();
      return;
    }

    const script = document.createElement("script");

    script.src =
      "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";

    script.onload = resolve;
    script.onerror = reject;

    document.head.appendChild(script);
  });
}


// ==========================================
// SUPABASE
// ==========================================

function getFileURL(fileName) {
  const encodedName = fileName
    .split("/")
    .map(part => encodeURIComponent(part))
    .join("/");

  return `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${encodedName}`;
}

function getVolumeNumber(name) {
  const match = name.match(/(?:vol(?:ume)?[\s._-]*)?(\d+)/i);
  return match ? Number(match[1]) : 9999;
}

function escapeHTML(text) {
  return String(text).replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}


// ==========================================
// CARREGAR VOLUMES
// ==========================================


async function listStorageFiles(prefix = "") {
  const response = await fetch(
    `${SUPABASE_URL}/storage/v1/object/list/${BUCKET}`,
    {
      method: "POST",
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        prefix,
        limit: 100,
        offset: 0,
        sortBy: {
          column: "name",
          order: "asc"
        }
      })
    }
  );

  if (!response.ok) {
    throw new Error("Erro ao buscar arquivos no Supabase.");
  }

  const files = await response.json();

  return files
    .filter(file => file.name && /\.pdf$/i.test(file.name))
    .map(file => ({
      ...file,
      path: prefix + file.name
    }));
}

async function loadVolumes() {
  try {
    const [vagabondFiles, berserkFiles] = await Promise.all([
      listStorageFiles(""),
      listStorageFiles("BERSERK/")
    ]);

    document.getElementById("vagabondStatus").textContent =
      `${vagabondFiles.length} arquivos disponíveis`;

    document.getElementById("berserkStatus").textContent =
      `${berserkFiles.length} arquivos disponíveis`;

    console.log("Vagabond:", vagabondFiles);
    console.log("Berserk:", berserkFiles);

  } catch (error) {
    console.error(error);
  }
}

// ==========================================
// EXIBIR VOLUMES
// ==========================================

function renderVolumes() {
  if (mangaFiles.length === 0) {
    volumeGrid.innerHTML = "<p>Nenhum PDF encontrado.</p>";
    return;
  }

  volumeGrid.innerHTML = mangaFiles.map((file, index) => `
    <article class="volume-item">
      <div class="volume-cover">
        <span>VOLUME</span>
        <strong>
          ${String(getVolumeNumber(file.name)).padStart(2, "0")}
        </strong>
      </div>

      <div class="volume-info">
        <h3>${escapeHTML(file.name.replace(/\.pdf$/i, ""))}</h3>
       <div class="volume-actions">
  <button class="read-volume" data-index="${index}">
    Ler volume
  </button>

  <a
    class="download-volume"
    href="${getFileURL(file.name)}"
    download
  >
 <svg viewBox="0 0 24 24"
     width="23" height="23"
     fill="none"
     stroke="currentColor"
     stroke-width="2.2"
     stroke-linecap="round"
     stroke-linejoin="round">
  <path d="M12 3v12"/>
  <path d="m6 9 6 6 6-6"/>
  <path d="M4 17v3h16v-3"/>
</svg>  
  </a>
</div>
      </div>
    </article>
  `).join("");
  volumeGrid.querySelectorAll(".read-volume").forEach(button => {
  button.addEventListener("click", () => {
    const index = Number(button.dataset.index);
    const file = mangaFiles[index];

    if (!file) return;

    const pdfURL = getFileURL(file.name);

    window.open(pdfURL, "_blank");
  });
});
}


// ==========================================
// ABRIR LEITOR
// ==========================================

async function openReader(index) {
  currentVolume = mangaFiles[index];

  if (!currentVolume) return;

  const thisLoadingVersion = ++loadingVersion;

  readerModal.hidden = false;
  document.body.style.overflow = "hidden";

  readerTitle.textContent = "Vagabond";
  readerFileName.textContent = currentVolume.name;

  readerViewport.innerHTML =
    '<div id="readerLoading">Preparando sua leitura...</div>';

  currentPage = 1;
  verticalZoom = 1;

  updateZoom();

  downloadButton.href =
    getFileURL(currentVolume.name) + "?download";

  if (pageObserver) {
    pageObserver.disconnect();
    pageObserver = null;
  }

  try {
    if (pdfLoadingTask) {
      await pdfLoadingTask.destroy();
      pdfLoadingTask = null;
    }

    if (thisLoadingVersion !== loadingVersion) return;

    await loadPdfJs();

    pdfjsLib.GlobalWorkerOptions.workerSrc =
      "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

    pdfLoadingTask = pdfjsLib.getDocument(
      getFileURL(currentVolume.name)
    );

    const loadingTask = pdfLoadingTask;
    const pdf = await loadingTask.promise;

    if (thisLoadingVersion !== loadingVersion) {
      await loadingTask.destroy();
      return;
    }

    currentPdf = pdf;

    totalPages.textContent = pdf.numPages;
    currentPageInput.max = pdf.numPages;

    readerViewport.innerHTML = "";

    for (let i = 1; i <= pdf.numPages; i++) {
      const wrapper = document.createElement("div");

      wrapper.className = "reader-page";
      wrapper.dataset.page = i;

      const canvas = document.createElement("canvas");

      wrapper.appendChild(canvas);
      readerViewport.appendChild(wrapper);
    }

    setupPageObserver();

    readerViewport.scrollTop = 0;
    readerViewport.scrollLeft = 0;

    applyVerticalZoom();

    await renderVerticalPage(1);

    currentPageInput.value = 1;
    updateProgress(1);

  } catch (error) {
    if (thisLoadingVersion !== loadingVersion) return;

    console.error(error);

    readerViewport.innerHTML =
      "<p>Não foi possível abrir o PDF. Confira o arquivo e tente novamente.</p>";
  }
}


// ==========================================
// RENDERIZAÇÃO PROGRESSIVA DAS PÁGINAS
// ==========================================

async function renderVerticalPage(pageNumber) {
  if (!currentPdf) return;

  const wrapper = document.querySelector(
    `.reader-page[data-page="${pageNumber}"]`
  );

  if (!wrapper) return;

  const canvas = wrapper.querySelector("canvas");

  if (canvas.dataset.rendered === "true") return;
  if (canvas.dataset.rendering === "true") return;

  canvas.dataset.rendering = "true";

  try {
    const page = await currentPdf.getPage(pageNumber);

    if (!currentPdf) return;

    const originalViewport = page.getViewport({ scale: 1 });

    const availableWidth = Math.max(
      250,
      readerViewport.clientWidth - 20
    );

    const fitScale = availableWidth / originalViewport.width;

    const pixelRatio = Math.min(
      window.devicePixelRatio || 1,
      2
    );

    const viewport = page.getViewport({
      scale: fitScale * pixelRatio
    });

    canvas.width = viewport.width;
    canvas.height = viewport.height;

    const context = canvas.getContext("2d");

    await page.render({
      canvasContext: context,
      viewport
    }).promise;

    canvas.dataset.rendered = "true";

  } catch (error) {
    console.error("Erro na página", pageNumber, error);

  } finally {
    canvas.dataset.rendering = "false";
  }
}


// ==========================================
// OBSERVAR PÁGINAS PRÓXIMAS
// ==========================================

function setupPageObserver() {
  if (pageObserver) {
    pageObserver.disconnect();
  }

  pageObserver = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        const number = Number(entry.target.dataset.page);
        renderVerticalPage(number);
      }
    });
  }, {
    root: readerViewport,
    rootMargin: "700px 0px"
  });

  document.querySelectorAll(".reader-page").forEach(page => {
    pageObserver.observe(page);
  });
}


// ==========================================
// ZOOM
// ==========================================

function updateZoom() {
  zoomLevel.textContent =
    `${Math.round(verticalZoom * 100)}%`;
}

function applyVerticalZoom() {
  document.querySelectorAll(".reader-page").forEach(page => {
    page.style.width = `${verticalZoom * 100}%`;
  });

  updateZoom();
}


// Alterar zoom preservando o ponto de referência
function setZoomAt(newZoom, focusX, focusY) {
  const oldZoom = verticalZoom;

  const contentX =
    (readerViewport.scrollLeft + focusX) / oldZoom;

  const contentY =
    (readerViewport.scrollTop + focusY) / oldZoom;

  verticalZoom = Math.max(0.6, Math.min(3, newZoom));

  applyVerticalZoom();

  requestAnimationFrame(() => {
    readerViewport.scrollLeft =
      contentX * verticalZoom - focusX;

    readerViewport.scrollTop =
      contentY * verticalZoom - focusY;
  });
}


// ==========================================
// GESTO DE PINÇA COM PONTO FOCAL
// ==========================================

function getTouchDistance(touches) {
  const dx = touches[0].clientX - touches[1].clientX;
  const dy = touches[0].clientY - touches[1].clientY;

  return Math.hypot(dx, dy);
}

readerViewport.addEventListener("touchstart", event => {
  if (event.touches.length !== 2) return;

  const rect = readerViewport.getBoundingClientRect();

  focalPinchDistance = getTouchDistance(event.touches);
  focalPinchZoom = verticalZoom;

  focalFocusX =
    (event.touches[0].clientX + event.touches[1].clientX) / 2 -
    rect.left;

  focalFocusY =
    (event.touches[0].clientY + event.touches[1].clientY) / 2 -
    rect.top;

  focalContentX =
    (readerViewport.scrollLeft + focalFocusX) / verticalZoom;

  focalContentY =
    (readerViewport.scrollTop + focalFocusY) / verticalZoom;

}, { passive: true });


readerViewport.addEventListener("touchmove", event => {
  if (event.touches.length !== 2 || !focalPinchDistance) {
    return;
  }

  event.preventDefault();

  const rect = readerViewport.getBoundingClientRect();

  const distance = getTouchDistance(event.touches);

  const newZoom = Math.max(
    0.6,
    Math.min(
      3,
      focalPinchZoom * distance / focalPinchDistance
    )
  );

  focalFocusX =
    (event.touches[0].clientX + event.touches[1].clientX) / 2 -
    rect.left;

  focalFocusY =
    (event.touches[0].clientY + event.touches[1].clientY) / 2 -
    rect.top;

  verticalZoom = newZoom;

  applyVerticalZoom();

  requestAnimationFrame(() => {
    readerViewport.scrollLeft =
      focalContentX * verticalZoom - focalFocusX;

    readerViewport.scrollTop =
      focalContentY * verticalZoom - focalFocusY;
  });

}, { passive: false });


readerViewport.addEventListener("touchend", event => {
  if (event.touches.length < 2) {
    focalPinchDistance = 0;
  }
}, { passive: true });


// ==========================================
// CONTROLES DE ZOOM
// ==========================================

document.getElementById("zoomIn").addEventListener("click", () => {
  setZoomAt(
    verticalZoom + 0.15,
    readerViewport.clientWidth / 2,
    readerViewport.clientHeight / 2
  );
});

document.getElementById("zoomOut").addEventListener("click", () => {
  setZoomAt(
    verticalZoom - 0.15,
    readerViewport.clientWidth / 2,
    readerViewport.clientHeight / 2
  );
});


// ==========================================
// IDENTIFICAR PÁGINA VISÍVEL
// ==========================================

function updateProgress(pageNumber) {
  if (!currentPdf) return;

  currentPage = pageNumber;

  currentPageInput.value = currentPage;

  readerProgress.style.width =
    `${(currentPage / currentPdf.numPages) * 100}%`;

  document.getElementById("prevPage").disabled =
    currentPage <= 1;

  document.getElementById("nextPage").disabled =
    currentPage >= currentPdf.numPages;
}


readerViewport.addEventListener("scroll", () => {
  if (!currentPdf) return;

  const pages = document.querySelectorAll(".reader-page");

  const viewportCenter =
    readerViewport.getBoundingClientRect().top +
    readerViewport.clientHeight / 2;

  let closestPage = 1;
  let closestDistance = Infinity;

  pages.forEach(page => {
    const rect = page.getBoundingClientRect();

    const center = rect.top + rect.height / 2;
    const distance = Math.abs(center - viewportCenter);

    if (distance < closestDistance) {
      closestDistance = distance;
      closestPage = Number(page.dataset.page);
    }
  });

  updateProgress(closestPage);
});


// ==========================================
// NAVEGAÇÃO ENTRE PÁGINAS
// ==========================================

function renderPage(pageNumber) {
  if (!currentPdf) return;

  const number = Math.max(
    1,
    Math.min(pageNumber, currentPdf.numPages)
  );

  const page = document.querySelector(
    `.reader-page[data-page="${number}"]`
  );

  if (!page) return;

  page.scrollIntoView({
    behavior: "smooth",
    block: "start"
  });

  renderVerticalPage(number);
}

document.getElementById("prevPage").addEventListener("click", () => {
  if (currentPage > 1) {
    renderPage(currentPage - 1);
  }
});

document.getElementById("nextPage").addEventListener("click", () => {
  if (currentPdf && currentPage < currentPdf.numPages) {
    renderPage(currentPage + 1);
  }
});

currentPageInput.addEventListener("change", () => {
  const number = Number(currentPageInput.value);

  if (Number.isFinite(number)) {
    renderPage(number);
  }
});


// ==========================================
// TELA CHEIA
// ==========================================

document.getElementById("fullscreenReader").addEventListener("click", () => {
  const container = document.querySelector(".reader-container");

  if (container.requestFullscreen) {
    container.requestFullscreen();
  }
});


// ==========================================
// FECHAR LEITOR
// ==========================================

function closeReader() {
  loadingVersion++;

  readerModal.hidden = true;
  document.body.style.overflow = "";

  if (pageObserver) {
    pageObserver.disconnect();
    pageObserver = null;
  }

  if (pdfLoadingTask) {
    pdfLoadingTask.destroy();
    pdfLoadingTask = null;
  }

  currentPdf = null;
}

document.getElementById("closeReader").addEventListener("click", closeReader);


// ==========================================
// ABRIR E FECHAR DETALHES DA OBRA
// ==========================================

document.getElementById("openVagabond").addEventListener("click", () => {
  const details = document.getElementById("workDetails");

  details.hidden = false;

  details.scrollIntoView({
    behavior: "smooth",
    block: "start"
  });
});

document.getElementById("backToCatalog").addEventListener("click", () => {
  const details = document.getElementById("workDetails");

  details.hidden = true;

  const library =
    document.getElementById("library") ||
    document.querySelector(".library-section");

  if (library) {
    library.scrollIntoView({
      behavior: "smooth"
    });
  }
});


// ==========================================
// TECLADO
// ==========================================

document.addEventListener("keydown", event => {
  if (readerModal.hidden) return;

  if (event.key === "Escape") {
    closeReader();
  }

  if (event.key === "ArrowRight") {
    if (currentPdf && currentPage < currentPdf.numPages) {
      renderPage(currentPage + 1);
    }
  }

  if (event.key === "ArrowLeft") {
    if (currentPage > 1) {
      renderPage(currentPage - 1);
    }
  }
});


// ABRIR DETALHES DO BERSERK
document.getElementById("openBerserk").addEventListener("click", () => {
  activeWork = "BERSERK";

  const details = document.getElementById("workDetails");

  details.querySelector(".work-information h2").textContent = "Berserk";
  details.querySelector(".work-information > p").textContent = "Kentaro Miura";

  details.querySelector(".work-synopsis").textContent =
    "A jornada de Guts em um mundo marcado por conflitos, mistérios e forças sobrenaturais.";

  document.getElementById("volumeCount").textContent =
    "Volumes de Berserk";

  details.hidden = false;

  details.scrollIntoView({
    behavior: "smooth",
    block: "start"
  });
});

// ==========================================
// INICIALIZAR SITE
// ==========================================

loadVolumes();
