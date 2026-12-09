import { Archive } from "https://esm.sh/libarchive.js@2.0.2";

// ==========================================
// MANGASGST
// Catálogo + Supabase + leitor CBR por páginas
// ==========================================

Archive.init({
  workerUrl: "./vendor/libarchive/worker-bundle.js"
});

console.log("MANGASGST: script carregado");
console.log("LIBARCHIVE importada:", Archive);

// ==========================================
// CONFIGURAÇÃO SUPABASE
// ==========================================

const SUPABASE_URL = "https://nrupuekyejolokhyffln.supabase.co";
const SUPABASE_KEY = "sb_publishable_YirVPPQVVxNnrOvyloaiKQ_lTACszqI";
const BUCKET = "mangas";
const PAGE_SIZE = 100;

// Pastas das obras
const WORKS = {
  GUERRA_SECRETAS: {
    title: "Guerra Secretas",
    author: "Jim Shooter e Mike Zeck",
    folder: "GUERRAS_SECRETAS/"
  },
  WATCHMEN: {
    title: "Watchmen",
    author: "Alan Moore e Dave Gibbons",
    folder: "WATCHMEN/"
  },
  BATMAN_ABSOLUTO: {
    title: "Batman Absoluto",
    author: "Scott Snyder e Nick Dragotta",
    folder: "BATMAN_ABSOLUTO/"
  },
  NANA: {
    title: "NANA",
    author: "Ai Yazawa",
    folder: "NANA/"
  },
  INVENCIVEL: {
    title: "Invencível",
    author: "Robert Kirkman",
    folder: "INVENCIVEL/"
  },
  THE_AMAZING_SPIDERMAN: {
    title: "The Amazing Spider-Man",
    author: "Stan Lee e outros",
    folder: "THE_AMAZING_SPIDERMAN/"
  },
  VAGABOND: {
    title: "Vagabond",
    author: "Takehiko Inoue",
    folder: "VAGABOND/"
  },
  BERSERK: {
    title: "Berserk",
    author: "Kentaro Miura",
    folder: "BERSERK/"
  }
};

// ==========================================
// ELEMENTOS DO CATÁLOGO
// ==========================================

const volumeGrid = document.getElementById("volumeGrid");
const workDetails = document.getElementById("workDetails");
const volumeCount = document.getElementById("volumeCount");
const libraryCount = document.getElementById("libraryCount");
const searchInput = document.getElementById("searchInput");
const catalogGrid = document.getElementById("catalogGrid");

// ==========================================
// ESTADO DO CATÁLOGO
// ==========================================

let activeWork = null;

const workFiles = Object.fromEntries(
  Object.keys(WORKS).map(key => [key, []])
);

const workVolumes = Object.fromEntries(
  Object.keys(WORKS).map(key => [key, []])
);

// IDs temporários ligam cada botão CBR ao arquivo correspondente.
const cbrFileRegistry = new Map();
let nextCbrFileId = 0;

// ==========================================
// ELEMENTOS E ESTADO DO LEITOR CBR
// ==========================================

const readerModal = document.getElementById("readerModal");
const readerContainer = document.getElementById("readerContainer");
const readerTitle = document.getElementById("readerTitle");
const readerFileName = document.getElementById("readerFileName");
const readerLoading = document.getElementById("readerLoading");
const readerLoadingText = document.getElementById("readerLoadingText");
const readerError = document.getElementById("readerError");
const readerViewport = document.getElementById("readerViewport");
const cbrPageImage = document.getElementById("cbrPageImage");
const currentPageInput = document.getElementById("currentPage");
const totalPagesLabel = document.getElementById("totalPages");
const readerProgress = document.getElementById("readerProgress");
const zoomLevel = document.getElementById("zoomLevel");
const readerDownload = document.getElementById("readerDownload");

let activeArchive = null;
let pageEntries = [];
let currentPageIndex = 0;
let currentWorkTitle = "";
let currentCbrFileName = "";
let currentPageLoadToken = 0;
let currentZoom = 1;
let currentImageUrl = null;
let cbrFetchController = null;

// Mantém no máximo algumas páginas convertidas em URLs de imagem.
// Isso ajuda a reduzir o uso de memória em celulares.
const pageUrlCache = new Map();

// Controle de gestos de toque/pointer: deslize e pinça.
const activePointers = new Map();
let swipeStart = null;
let pinchStartDistance = 0;
let pinchStartZoom = 1;
let isPinching = false;

// ==========================================
// FUNÇÕES AUXILIARES
// ==========================================

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[character]);
}

function getFileURL(filePath) {
  const encodedPath = String(filePath)
    .split("/")
    .map(part => encodeURIComponent(part))
    .join("/");

  return `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${encodedPath}`;
}

function getDownloadURL(filePath) {
  return `${getFileURL(filePath)}?download`;
}

function getVolumeNumber(name) {
  const fileName = String(name);
  const volumeMatch = fileName.match(/vol(?:ume)?[\s._-]*0*(\d+)/i);

  if (volumeMatch) return Number(volumeMatch[1]);

  const numberMatch = fileName.match(/(\d+)/);
  return numberMatch ? Number(numberMatch[1]) : 9999;
}

function getPartNumber(name) {
  const match = String(name).match(/(?:parte|part)[\s._-]*0*(\d+)/i);
  return match ? Number(match[1]) : 1;
}

function isCbrFile(fileName) {
  return /\.cbr$/i.test(String(fileName));
}

function formatFileSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// ==========================================
// BUSCAR ARQUIVOS NO SUPABASE
// COM PAGINAÇÃO AUTOMÁTICA
// ==========================================

async function listStorageFiles(prefix) {
  let allFiles = [];
  let offset = 0;

  while (true) {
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
          limit: PAGE_SIZE,
          offset,
          sortBy: {
            column: "name",
            order: "asc"
          }
        })
      }
    );

    if (!response.ok) {
      throw new Error(`Erro ao acessar ${prefix}: ${response.status}`);
    }

    const files = await response.json();
    console.log(`Lote encontrado em ${prefix}:`, files.length, "arquivos");
    allFiles.push(...files);

    if (files.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }

  return allFiles
    .filter(file => file.name && /\.(pdf|cbr)$/i.test(file.name))
    .map(file => {
      const path = file.name.startsWith(prefix)
        ? file.name
        : prefix + file.name;

      return { ...file, path };
    });
}

// ==========================================
// AGRUPAR VOLUMES E PARTES
// ==========================================

function groupVolumes(files) {
  const groups = {};

  files.forEach(file => {
    const number = getVolumeNumber(file.name);

    if (number === 9999) {
      console.warn("Arquivo sem número de volume:", file.name);
      return;
    }

    if (!groups[number]) {
      groups[number] = { number, parts: [] };
    }

    groups[number].parts.push(file);
  });

  return Object.values(groups)
    .map(volume => ({
      ...volume,
      parts: volume.parts.sort((a, b) => {
        const partDifference = getPartNumber(a.name) - getPartNumber(b.name);
        return partDifference || a.name.localeCompare(b.name, "pt-BR", { numeric: true });
      })
    }))
    .sort((a, b) => a.number - b.number);
}

// ==========================================
// CARREGAR AS OBRAS
// ==========================================

async function loadVolumes() {
  try {
    if (volumeGrid) {
      volumeGrid.innerHTML = "<p>Carregando biblioteca...</p>";
    }

    const works = Object.keys(WORKS);
    const results = await Promise.all(
      works.map(key => listStorageFiles(WORKS[key].folder))
    );

    works.forEach((key, index) => {
      workFiles[key] = results[index];
      workVolumes[key] = groupVolumes(results[index]);

      const status = document.getElementById(`${key.toLowerCase()}Status`);
      if (status) {
        status.textContent = `${workVolumes[key].length} volumes disponíveis`;
      }

      console.log(`${WORKS[key].title}:`, workVolumes[key]);
      console.log("TOTAL DE ARQUIVOS:", key, workFiles[key].length);
    });

    if (libraryCount) {
      const totalWorks = works.filter(key => workVolumes[key].length > 0).length;
      libraryCount.textContent = `${totalWorks} ${totalWorks === 1 ? "obra" : "obras"}`;
    }

    if (activeWork) renderVolumes();
  } catch (error) {
    console.error("Erro ao carregar biblioteca:", error);
    if (volumeGrid) {
      volumeGrid.innerHTML = "<p>Erro ao carregar os volumes. Verifique o Supabase.</p>";
    }
  }
}

// ==========================================
// ABRIR DETALHES DA OBRA
// ==========================================

function openWork(work) {
  const selected = WORKS[work];
  if (!selected || !workDetails) return;

  activeWork = work;

  const titleElement = workDetails.querySelector(".work-information h2");
  const authorElement = workDetails.querySelector(".work-information > p");
  const synopsisElement = workDetails.querySelector(".work-synopsis");
  const coverElement = workDetails.querySelector(".work-cover-placeholder");

  if (titleElement) titleElement.textContent = selected.title;
  if (authorElement) authorElement.textContent = selected.author;
  if (coverElement) coverElement.textContent = selected.title.toUpperCase();

  const synopsis = {
    WATCHMEN: "Em uma realidade alternativa onde super-heróis fazem parte da sociedade, o assassinato de um antigo vigilante leva um grupo de heróis a investigar uma conspiração que ameaça mudar o destino do mundo. Uma das graphic novels mais marcantes da história dos quadrinhos.",
    GUERRA_SECRETAS: "Quando heróis e vilões de diferentes realidades são transportados para o Mundo de Batalha, eles são obrigados a enfrentar conflitos que podem mudar o destino de todo o multiverso. Uma das histórias mais marcantes da Marvel.",
    BATMAN_ABSOLUTO: "Bruce Wayne vive em uma realidade alternativa, onde sua origem e seu caminho para se tornar o Batman são completamente diferentes. Nesta nova versão, ele enfrenta uma Gotham marcada pela violência e pela corrupção.",
    NANA: "Duas jovens com o mesmo nome se encontram em Tóquio e têm suas vidas conectadas pela música, amizade e escolhas pessoais.",
    INVENCIVEL: "Mark Grayson tenta equilibrar sua vida comum com as responsabilidades de ser um super-herói.",
    THE_AMAZING_SPIDERMAN: "Peter Parker enfrenta desafios pessoais enquanto protege Nova York como o Homem-Aranha.",
    VAGABOND: "Inspirado na vida do lendário espadachim Miyamoto Musashi, Vagabond acompanha uma jornada de amadurecimento e descoberta.",
    BERSERK: "A jornada de Guts em um mundo marcado por conflitos, mistérios e forças sobrenaturais."
  };

  if (synopsisElement) synopsisElement.textContent = synopsis[work] || "";
  workDetails.hidden = false;
  renderVolumes();
  workDetails.scrollIntoView({ behavior: "smooth", block: "start" });
}

// ==========================================
// EXIBIR VOLUMES
// ==========================================

function renderDownloadIcon() {
  return `
    <svg viewBox="0 0 24 24" width="23" height="23" fill="none"
         stroke="currentColor" stroke-width="2.2" stroke-linecap="round"
         stroke-linejoin="round" aria-hidden="true">
      <path d="M12 3v12" />
      <path d="m6 9 6 6 6-6" />
      <path d="M4 17v3h16v-3" />
    </svg>
  `;
}

function renderPart(file, title, volumeNumber) {
  const partNumber = getPartNumber(file.name);
  const fileURL = getFileURL(file.path);
  const downloadURL = getDownloadURL(file.path);
  const isCbr = isCbrFile(file.name);

  let readControl;

  if (isCbr) {
    const registryId = String(++nextCbrFileId);
    cbrFileRegistry.set(registryId, {
      file,
      title,
      volumeNumber,
      partNumber
    });

    readControl = `
      <button
        class="read-volume cbr-read-button"
        type="button"
        data-cbr-id="${registryId}"
      >
        Ler parte ${partNumber}
      </button>
    `;
  } else {
    // PDFs mantêm o comportamento atual: abrem no visualizador do navegador.
    readControl = `
      <a
        class="read-volume"
        href="${escapeHTML(fileURL)}"
        target="_blank"
        rel="noopener noreferrer"
      >
        Ler parte ${partNumber}
      </a>
    `;
  }

  return `
    <div class="part-item">
      ${readControl}
      <a
        class="download-volume"
        href="${escapeHTML(downloadURL)}"
        aria-label="Baixar ${escapeHTML(file.name)}"
        title="Baixar arquivo"
      >
        ${renderDownloadIcon()}
      </a>
    </div>
  `;
}

function renderVolumes() {
  if (!activeWork || !volumeGrid) return;

  const volumes = workVolumes[activeWork] || [];
  const title = WORKS[activeWork].title;
  cbrFileRegistry.clear();
  nextCbrFileId = 0;

  if (volumeCount) {
    volumeCount.textContent = `${volumes.length} volumes disponíveis`;
  }

  if (volumes.length === 0) {
    volumeGrid.innerHTML = "<p>Nenhum volume encontrado nesta coleção.</p>";
    return;
  }

  volumeGrid.innerHTML = volumes.map(volume => `
    <article class="volume-item">
      <div class="volume-cover">
        <span>VOLUME</span>
        <strong>${String(volume.number).padStart(3, "0")}</strong>
      </div>

      <div class="volume-info">
        <h3>${escapeHTML(title)} Vol. ${String(volume.number).padStart(3, "0")}</h3>
        <p>${volume.parts.length} ${volume.parts.length === 1 ? "parte" : "partes"}</p>
        <div class="volume-actions">
          ${volume.parts.map(file => renderPart(file, title, volume.number)).join("")}
        </div>
      </div>
    </article>
  `).join("");
}

// ==========================================
// LEITOR CBR — LISTAGEM E EXTRAÇÃO GRADUAL
// ==========================================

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

function setReaderLoading(message) {
  if (readerLoadingText) readerLoadingText.textContent = message;
  if (readerLoading) readerLoading.hidden = false;
  if (cbrPageImage) cbrPageImage.hidden = true;
}

function showReaderError(message) {
  if (readerLoading) readerLoading.hidden = true;
  if (cbrPageImage) cbrPageImage.hidden = true;
  if (readerError) {
    readerError.textContent = message;
    readerError.hidden = false;
  }
}

function hideReaderError() {
  if (readerError) {
    readerError.textContent = "";
    readerError.hidden = true;
  }
}

function updateReaderControls() {
  const total = pageEntries.length;
  const displayedPage = total ? currentPageIndex + 1 : 0;

  if (currentPageInput) {
    currentPageInput.value = String(displayedPage);
    currentPageInput.max = String(total || 1);
  }
  if (totalPagesLabel) totalPagesLabel.textContent = String(total);
  if (readerProgress) {
    readerProgress.style.width = total
      ? `${(displayedPage / total) * 100}%`
      : "0%";
  }

  const prevButton = document.getElementById("prevPage");
  const nextButton = document.getElementById("nextPage");
  if (prevButton) prevButton.disabled = displayedPage <= 1;
  if (nextButton) nextButton.disabled = displayedPage >= total;
}

function distanceBetweenPoints(first, second) {
  const dx = first.x - second.x;
  const dy = first.y - second.y;
  return Math.hypot(dx, dy);
}

function setZoom(value) {
  currentZoom = Math.min(3, Math.max(1, value));
  if (cbrPageImage) {
    cbrPageImage.style.transform = `scale(${currentZoom})`;
  }
  if (zoomLevel) zoomLevel.textContent = `${Math.round(currentZoom * 100)}%`;
}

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

    // Se a página deixou de ser próxima da página atual enquanto extraía,
    // libera a URL para evitar acumular imagens na memória.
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

async function showCbrPage(index, direction = 0) {
  if (index < 0 || index >= pageEntries.length) return;

  currentPageIndex = index;
  currentPageLoadToken += 1;
  const loadToken = currentPageLoadToken;
  hideReaderError();
  updateReaderControls();
  setReaderLoading(`Carregando página ${index + 1} de ${pageEntries.length}...`);
  setZoom(1);

  try {
    const objectURL = await getPageObjectURL(index);
    if (loadToken !== currentPageLoadToken) return;

    if (cbrPageImage) {
      cbrPageImage.src = objectURL;
      cbrPageImage.alt = `Página ${index + 1} de ${currentCbrFileName}`;
      cbrPageImage.classList.remove("page-enter-from-left", "page-enter-from-right");
      // Força a reinicialização da animação entre as páginas.
      void cbrPageImage.offsetWidth;
      cbrPageImage.classList.add(
        direction >= 0 ? "page-enter-from-right" : "page-enter-from-left"
      );
      cbrPageImage.hidden = false;
      cbrPageImage.style.transform = "scale(1)";
    }

    currentImageUrl = objectURL;
    if (readerLoading) readerLoading.hidden = true;
    revokeCachedPageUrls(index);
    updateReaderControls();

    // Deixa a próxima página pronta em segundo plano, mas sem exibi-la.
    prefetchNextPage(index);
  } catch (error) {
    console.error("Erro ao extrair página do CBR:", error);
    if (loadToken === currentPageLoadToken) {
      showReaderError("Não foi possível extrair esta página. Feche o leitor e tente abrir o volume novamente.");
    }
  }
}

function resetReaderState() {
  currentPageLoadToken += 1;

  if (cbrFetchController) {
    cbrFetchController.abort();
    cbrFetchController = null;
  }

  if (cbrPageImage) {
    cbrPageImage.removeAttribute("src");
    cbrPageImage.hidden = true;
    cbrPageImage.style.transform = "scale(1)";
    cbrPageImage.classList.remove("page-enter-from-left", "page-enter-from-right");
  }

  for (const cachedValue of pageUrlCache.values()) {
    if (typeof cachedValue === "string") URL.revokeObjectURL(cachedValue);
  }
  pageUrlCache.clear();

  activeArchive = null;
  pageEntries = [];
  currentPageIndex = 0;
  currentImageUrl = null;
  currentZoom = 1;
  activePointers.clear();
  swipeStart = null;
  isPinching = false;
  hideReaderError();
  updateReaderControls();
}

async function openCbrReader(registeredFile) {
  if (!readerModal || !registeredFile) return;

  resetReaderState();
  currentWorkTitle = registeredFile.title;
  currentCbrFileName = registeredFile.file.name;

  if (readerTitle) readerTitle.textContent = currentWorkTitle;
  if (readerFileName) {
    readerFileName.textContent = `${currentCbrFileName} · ${formatFileSize(registeredFile.file.metadata?.size)}`;
  }
  if (readerDownload) {
    readerDownload.href = getDownloadURL(registeredFile.file.path);
    readerDownload.download = registeredFile.file.name;
  }
  if (readerModal) readerModal.hidden = false;
  document.body.classList.add("reader-open");
  setReaderLoading("Baixando o volume do Supabase...");
  updateReaderControls();

  cbrFetchController = new AbortController();

  try {
    const response = await fetch(getFileURL(registeredFile.file.path), {
      signal: cbrFetchController.signal
    });

    if (!response.ok) {
      throw new Error(`O Supabase respondeu com o erro ${response.status}.`);
    }

    const blob = await response.blob();
    if (!blob.size) throw new Error("O arquivo baixado está vazio.");

    setReaderLoading("Preparando o arquivo CBR...");
    const archiveFile = new File(
      [blob],
      registeredFile.file.name,
      { type: blob.type || "application/x-rar-compressed" }
    );

    activeArchive = await Archive.open(archiveFile);
    setReaderLoading("Lendo a lista de páginas...");

    const fileTree = await activeArchive.getFilesObject();
    pageEntries = collectCompressedImages(fileTree);
    pageEntries.sort((a, b) =>
      a.path.localeCompare(b.path, "pt-BR", { numeric: true, sensitivity: "base" })
    );

    if (!pageEntries.length) {
      throw new Error("Não encontrei imagens JPG, PNG, WEBP ou GIF dentro deste CBR.");
    }

    if (readerFileName) {
      readerFileName.textContent = `${currentCbrFileName} · ${pageEntries.length} páginas`;
    }

    await showCbrPage(0, 1);
  } catch (error) {
    if (error.name === "AbortError") return;
    console.error("Erro ao abrir o CBR:", error);
    showReaderError(error.message || "Não foi possível abrir este arquivo CBR.");
  } finally {
    cbrFetchController = null;
  }
}

function closeCbrReader() {
  resetReaderState();
  if (readerModal) readerModal.hidden = true;
  document.body.classList.remove("reader-open");
}

function goToNextPage() {
  if (currentZoom > 1.05) return;
  if (currentPageIndex < pageEntries.length - 1) {
    showCbrPage(currentPageIndex + 1, 1);
  }
}

function goToPreviousPage() {
  if (currentZoom > 1.05) return;
  if (currentPageIndex > 0) {
    showCbrPage(currentPageIndex - 1, -1);
  }
}

// ==========================================
// GESTOS: DESLIZAR PARA TROCAR A PÁGINA
// Esquerda = próxima página; direita = página anterior.
// Dois dedos = zoom.
// ==========================================

if (readerViewport) {
  readerViewport.addEventListener("pointerdown", event => {
    if (readerModal?.hidden) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;

    try {
      readerViewport.setPointerCapture(event.pointerId);
    } catch (_) {
      // Alguns navegadores podem não permitir captura neste momento.
    }

    activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (activePointers.size === 1) {
      swipeStart = {
        x: event.clientX,
        y: event.clientY,
        time: Date.now()
      };
      isPinching = false;
    } else if (activePointers.size === 2) {
      const points = Array.from(activePointers.values());
      pinchStartDistance = distanceBetweenPoints(points[0], points[1]);
      pinchStartZoom = currentZoom;
      isPinching = true;
    }
  });

  readerViewport.addEventListener("pointermove", event => {
    if (!activePointers.has(event.pointerId)) return;

    activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (activePointers.size >= 2) {
      const points = Array.from(activePointers.values());
      const currentDistance = distanceBetweenPoints(points[0], points[1]);
      if (pinchStartDistance > 0) {
        setZoom(pinchStartZoom * (currentDistance / pinchStartDistance));
      }
    }
  });

  function finishPointer(event) {
    const start = swipeStart;
    const wasSinglePointer = activePointers.size === 1;
    activePointers.delete(event.pointerId);

    if (wasSinglePointer && start && !isPinching && currentZoom <= 1.05) {
      const deltaX = event.clientX - start.x;
      const deltaY = event.clientY - start.y;
      const elapsed = Date.now() - start.time;
      const minimumSwipe = elapsed < 250 ? 35 : 55;

      if (Math.abs(deltaX) >= minimumSwipe && Math.abs(deltaX) > Math.abs(deltaY) * 1.2) {
        if (deltaX < 0) goToNextPage();
        else goToPreviousPage();
      }
    }

    if (activePointers.size === 0) {
      swipeStart = null;
      isPinching = false;
    } else if (activePointers.size === 1) {
      swipeStart = null;
      isPinching = false;
    }
  }

  readerViewport.addEventListener("pointerup", finishPointer);
  readerViewport.addEventListener("pointercancel", finishPointer);
}

// ==========================================
// CONTROLES DO LEITOR
// ==========================================

const closeReaderButton = document.getElementById("closeReader");
const previousPageButton = document.getElementById("prevPage");
const nextPageButton = document.getElementById("nextPage");
const zoomOutButton = document.getElementById("zoomOut");
const zoomInButton = document.getElementById("zoomIn");
const fullscreenReaderButton = document.getElementById("fullscreenReader");

if (closeReaderButton) closeReaderButton.addEventListener("click", closeCbrReader);
if (previousPageButton) previousPageButton.addEventListener("click", goToPreviousPage);
if (nextPageButton) nextPageButton.addEventListener("click", goToNextPage);
if (zoomOutButton) zoomOutButton.addEventListener("click", () => setZoom(currentZoom - 0.2));
if (zoomInButton) zoomInButton.addEventListener("click", () => setZoom(currentZoom + 0.2));

if (currentPageInput) {
  currentPageInput.addEventListener("change", () => {
    const requestedPage = Number(currentPageInput.value);
    if (!Number.isFinite(requestedPage)) return;
    const targetIndex = Math.min(pageEntries.length - 1, Math.max(0, Math.floor(requestedPage) - 1));
    showCbrPage(targetIndex, targetIndex >= currentPageIndex ? 1 : -1);
  });
}

if (fullscreenReaderButton && readerContainer) {
  fullscreenReaderButton.addEventListener("click", async () => {
    try {
      if (!document.fullscreenElement) {
        await readerContainer.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch (error) {
      console.warn("Tela cheia não disponível:", error);
    }
  });
}

if (readerModal) {
  readerModal.addEventListener("click", event => {
    if (event.target === readerModal) closeCbrReader();
  });
}

document.addEventListener("keydown", event => {
  if (readerModal?.hidden) return;

  if (event.key === "Escape") closeCbrReader();
  if (event.key === "ArrowRight") goToNextPage();
  if (event.key === "ArrowLeft") goToPreviousPage();
});

// Delegação: os botões CBR são criados dinamicamente pelo renderVolumes().
if (volumeGrid) {
  volumeGrid.addEventListener("click", event => {
    const button = event.target.closest("[data-cbr-id]");
    if (!button) return;

    const registeredFile = cbrFileRegistry.get(button.dataset.cbrId);
    if (registeredFile) openCbrReader(registeredFile);
  });
}

// ==========================================
// BOTÕES DAS OBRAS
// ==========================================

function bindWorkButton(buttonId, workKey) {
  const button = document.getElementById(buttonId);
  if (button) button.addEventListener("click", () => openWork(workKey));
}

bindWorkButton("openVagabond", "VAGABOND");
bindWorkButton("openWatchmen", "WATCHMEN");
bindWorkButton("openBerserk", "BERSERK");
bindWorkButton("openNana", "NANA");
bindWorkButton("openInvencivel", "INVENCIVEL");
bindWorkButton("openTheAmazingSpiderman", "THE_AMAZING_SPIDERMAN");
bindWorkButton("openBatmanAbsoluto", "BATMAN_ABSOLUTO");
bindWorkButton("openGuerraSecretas", "GUERRA_SECRETAS");

// ==========================================
// VOLTAR AO CATÁLOGO
// ==========================================

const backToCatalogButton = document.getElementById("backToCatalog");
if (backToCatalogButton) {
  backToCatalogButton.addEventListener("click", () => {
    if (workDetails) workDetails.hidden = true;
    activeWork = null;
    const librarySection = document.getElementById("biblioteca");
    if (librarySection) {
      librarySection.scrollIntoView({ behavior: "smooth" });
    }
  });
}

// ==========================================
// PESQUISA
// ==========================================

function filterCatalog() {
  if (!searchInput || !catalogGrid) return;

  const search = searchInput.value.toLowerCase().trim();
  const activeCategory = document.querySelector(".category-button.active");
  const category = activeCategory ? activeCategory.dataset.category : "all";
  const cards = catalogGrid.querySelectorAll(".manga-card");
  let visibleCount = 0;

  cards.forEach(card => {
    const title = (card.dataset.title || "").toLowerCase();
    const cardCategory = card.dataset.category;
    const matchesSearch = title.includes(search);
    const matchesCategory = category === "all" || category === cardCategory;
    const visible = matchesSearch && matchesCategory;

    card.hidden = !visible;
    if (visible) visibleCount += 1;
  });

  if (libraryCount) {
    libraryCount.textContent = `${visibleCount} ${visibleCount === 1 ? "obra" : "obras"}`;
  }
}

if (searchInput) searchInput.addEventListener("input", filterCatalog);

// ==========================================
// FILTROS DE CATEGORIA
// ==========================================

document.querySelectorAll(".category-button").forEach(button => {
  button.addEventListener("click", () => {
    document.querySelectorAll(".category-button").forEach(item => {
      item.classList.remove("active");
    });

    button.classList.add("active");
    filterCatalog();
  });
});

// ==========================================
// MENU MOBILE
// ==========================================

const menuButton = document.getElementById("menuButton");
const navigation = document.querySelector(".navigation");

if (menuButton && navigation) {
  menuButton.addEventListener("click", () => {
    navigation.classList.toggle("active");
  });

  navigation.querySelectorAll("a").forEach(link => {
    link.addEventListener("click", () => navigation.classList.remove("active"));
  });
}

// ==========================================
// INICIALIZAR SITE
// ==========================================

loadVolumes();
