// ==========================================
// QUADRINHOSGST — catálogo, detalhes da obra, favoritos e retomada
// ==========================================

import { CATALOG } from "./catalog.js";
import {
  escapeHTML,
  normalizeText,
  debounce,
  showToast
} from "./utils.js";
import {
  getFileURL,
  getDownloadURL,
  getPartNumber,
  isCbrFile,
  listStorageFiles,
  groupVolumes
} from "./api.js";
import {
  saveProgress,
  getProgressEntry,
  removeProgress,
  listRecentProgress,
  isFavorite,
  toggleFavorite
} from "./store.js";
import { closeCbrReader, openCbrReader } from "./cbr-reader.js";
import { closePdfReader, openPdfReader } from "./pdf-reader.js";

// ==========================================
// DADOS
// ==========================================

const BASE_TITLE = document.title;

const WORKS = Object.fromEntries(
  CATALOG.map(work => [
    work.id,
    {
      ...work,
      folder: `${String(work.folder).replace(/^\/+|\/+$/g, "")}/`
    }
  ])
);

// Estado de cada obra: loading | ready | error
const workState = Object.fromEntries(
  Object.keys(WORKS).map(id => [
    id,
    { status: "loading", files: [], volumes: [] }
  ])
);

const filters = { search: "", category: "all", sort: "default" };

let activeWork = null;
let renderedKey = "";
let lastTrigger = null;
let lastTriggerPartId = null;
let activeReaderType = null;

const partRegistry = new Map();
let nextPartId = 0;

// ==========================================
// ELEMENTOS
// ==========================================

const $ = id => document.getElementById(id);

const catalogGrid = $("catalogGrid");
const libraryCount = $("libraryCount");
const searchInput = $("searchInput");
const sortSelect = $("sortSelect");
const categoryButtons = document.querySelectorAll(".category-button");

const continueSection = $("continueSection");
const continueList = $("continueList");

const workDetails = $("workDetails");
const workCover = $("workCover");
const workTitle = $("workTitle");
const workAuthor = $("workAuthor");
const workSynopsis = $("workSynopsis");
const volumeCount = $("volumeCount");
const volumeGrid = $("volumeGrid");
const volumeError = $("volumeError");
const retryButton = $("retryVolumes");
const backButton = $("backToCatalog");

const menuButton = $("menuButton");
const navigation = $("mainNav");

// ==========================================
// TEXTOS E CAPAS
// ==========================================

function volumesText(count) {
  return `${count} ${count === 1 ? "volume disponível" : "volumes disponíveis"}`;
}

function statusMarkup(id) {
  const state = workState[id];

  if (state.status === "loading") {
    return `<span class="skeleton-pill" aria-hidden="true"></span>
            <span class="sr-only">Carregando volumes...</span>`;
  }

  if (state.status === "error") return "Erro ao carregar";

  return escapeHTML(volumesText(state.volumes.length));
}

function coverImageMarkup(work) {
  if (!work.cover) return "";

  return `
    <img
      class="cover-image"
      src="${escapeHTML(work.cover)}"
      alt="Capa de ${escapeHTML(work.title)}"
      loading="lazy"
      decoding="async"
    >
  `;
}

function setWorkCover(element, work) {
  element.textContent = "";
  element.classList.remove("has-image");

  if (!work.cover) {
    element.textContent = work.title.toUpperCase();
    return;
  }

  const image = document.createElement("img");

  image.src = work.cover;
  image.alt = `Capa de ${work.title}`;
  image.decoding = "async";

  image.addEventListener("error", () => {
    element.textContent = work.title.toUpperCase();
    element.classList.remove("has-image");
  });

  element.classList.add("has-image");
  element.appendChild(image);
}

// ==========================================
// CARREGAR OBRAS
// ==========================================

let refreshQueued = false;

function scheduleRefresh() {
  if (refreshQueued) return;

  refreshQueued = true;

  requestAnimationFrame(() => {
    refreshQueued = false;
    renderCatalog();
  });
}

async function loadWork(id, { force = false } = {}) {
  const state = workState[id];

  state.status = "loading";
  scheduleRefresh();

  if (activeWork === id) renderVolumes();

  try {
    const files = await listStorageFiles(WORKS[id].folder, { force });

    state.files = files;
    state.volumes = groupVolumes(files);
    state.status = "ready";
  } catch (error) {
    console.error(`Erro ao carregar "${WORKS[id].title}":`, error);

    state.files = [];
    state.volumes = [];
    state.status = "error";
  }

  scheduleRefresh();

  if (activeWork === id) renderVolumes();
}

// Uma obra com problema não derruba as demais.
async function loadAllWorks() {
  await Promise.allSettled(Object.keys(WORKS).map(id => loadWork(id)));
}

// ==========================================
// CATÁLOGO: FILTRAR, ORDENAR E DESENHAR
// ==========================================

function getVisibleWorks() {
  const search = normalizeText(filters.search);

  const list = CATALOG.filter(work => {
    const state = workState[work.id];

    // Esconde obras que carregaram, mas não têm nenhum volume.
    if (state.status === "ready" && state.volumes.length === 0) return false;

    if (filters.category === "favorites") {
      if (!isFavorite(work.id)) return false;
    } else if (
      filters.category !== "all" &&
      work.category !== filters.category
    ) {
      return false;
    }

    if (search) {
      const haystack = normalizeText(`${work.title} ${work.author}`);
      if (!haystack.includes(search)) return false;
    }

    return true;
  });

  const byTitle = (a, b) => a.title.localeCompare(b.title, "pt-BR");
  const yearOf = work => Number(work.year) || 0;

  switch (filters.sort) {
    case "az":
      list.sort(byTitle);
      break;
    case "za":
      list.sort((a, b) => byTitle(b, a));
      break;
    case "newest":
      list.sort((a, b) => yearOf(b) - yearOf(a));
      break;
    case "oldest":
      list.sort((a, b) => yearOf(a) - yearOf(b));
      break;
    default:
      break;
  }

  return list;
}

function favoriteLabel(work, active) {
  return active
    ? `Remover ${work.title} dos favoritos`
    : `Adicionar ${work.title} aos favoritos`;
}

function cardMarkup(work) {
  const favorite = isFavorite(work.id);

  return `
    <article class="manga-card" data-id="${escapeHTML(work.id)}">
      <div class="cover-container">
        <div class="vagabond-cover">
          <span class="cover-small">${escapeHTML(work.author)}</span>
          <span class="cover-title">${escapeHTML(work.title)}</span>
          <span class="cover-number">${escapeHTML(work.year || "")}</span>
          <span class="cover-bottom">QUADRINHOSGST</span>
        </div>

        ${coverImageMarkup(work)}

        <span class="cover-tag">
          ${work.category === "manga" ? "MANGÁ" : "HQ"}
        </span>

        <button
          class="favorite-button${favorite ? " is-active" : ""}"
          type="button"
          data-favorite-id="${escapeHTML(work.id)}"
          aria-pressed="${favorite}"
          aria-label="${escapeHTML(favoriteLabel(work, favorite))}"
        >${favorite ? "★" : "☆"}</button>
      </div>

      <div class="card-content">
        <div class="card-title-area">
          <h3>${escapeHTML(work.title)}</h3>
          <span class="card-year">${escapeHTML(work.year || "")}</span>
        </div>

        <p class="card-author">${escapeHTML(work.author)}</p>
        <p class="card-description">${escapeHTML(work.synopsis || "")}</p>

        <div class="card-footer">
          <span
            class="volume-status${workState[work.id].status === "error" ? " is-error" : ""}"
            data-status-for="${escapeHTML(work.id)}"
          >${statusMarkup(work.id)}</span>

          <button
            class="read-button"
            type="button"
            data-work-id="${escapeHTML(work.id)}"
          >Ver obra →</button>
        </div>
      </div>
    </article>
  `;
}

function emptyMessage() {
  const search = searchInput.value.trim();

  if (filters.category === "favorites" && !search) {
    return "Você ainda não favoritou nenhuma obra. Toque na ☆ de um card para salvar aqui.";
  }

  if (search) {
    return `Nenhuma obra encontrada para "${escapeHTML(search)}".`;
  }

  return "Nenhuma obra disponível no momento.";
}

function updateLibraryCount(total) {
  libraryCount.textContent = `${total} ${total === 1 ? "obra" : "obras"}`;
}

// Atualiza só o texto de status (sem refazer os cards).
function updateCardStatuses() {
  catalogGrid.querySelectorAll("[data-status-for]").forEach(element => {
    const id = element.dataset.statusFor;

    if (!workState[id]) return;

    element.innerHTML = statusMarkup(id);
    element.classList.toggle("is-error", workState[id].status === "error");
  });
}

function renderCatalog({ force = false } = {}) {
  const visible = getVisibleWorks();
  const key = `${filters.category}|${filters.sort}|${visible.map(work => work.id).join(",")}`;

  updateLibraryCount(visible.length);

  if (!force && key === renderedKey) {
    updateCardStatuses();
    return;
  }

  renderedKey = key;

  if (!visible.length) {
    catalogGrid.innerHTML = `<p class="empty-message">${emptyMessage()}</p>`;
    return;
  }

  catalogGrid.innerHTML = visible.map(cardMarkup).join("");
}

// Se a imagem da capa falhar, volta para a capa tipográfica.
catalogGrid.addEventListener(
  "error",
  event => {
    if (event.target.classList?.contains("cover-image")) {
      event.target.remove();
    }
  },
  true
);

catalogGrid.addEventListener("click", event => {
  const favoriteButton = event.target.closest("[data-favorite-id]");

  if (favoriteButton) {
    const id = favoriteButton.dataset.favoriteId;
    const work = WORKS[id];

    if (!work) return;

    const active = toggleFavorite(id);

    if (filters.category === "favorites") {
      renderCatalog({ force: true });
    } else {
      favoriteButton.classList.toggle("is-active", active);
      favoriteButton.setAttribute("aria-pressed", String(active));
      favoriteButton.setAttribute("aria-label", favoriteLabel(work, active));
      favoriteButton.textContent = active ? "★" : "☆";
    }

    return;
  }

  const workButton = event.target.closest("[data-work-id]");

  if (workButton) {
    const id = workButton.dataset.workId;

    if (!WORKS[id]) {
      console.error("Obra não encontrada no catálogo:", id);
      return;
    }

    lastTrigger = workButton;
    location.hash = `obra-${encodeURIComponent(id)}`;
  }
});

// ==========================================
// PESQUISA, CATEGORIAS E ORDENAÇÃO
// ==========================================

searchInput.addEventListener(
  "input",
  debounce(() => {
    filters.search = searchInput.value;
    renderCatalog({ force: true });
  }, 120)
);

categoryButtons.forEach(button => {
  button.addEventListener("click", () => {
    categoryButtons.forEach(item => {
      item.classList.remove("active");
      item.setAttribute("aria-pressed", "false");
    });

    button.classList.add("active");
    button.setAttribute("aria-pressed", "true");

    filters.category = button.dataset.category;
    renderCatalog({ force: true });
  });
});

sortSelect.addEventListener("change", () => {
  filters.sort = sortSelect.value;
  renderCatalog({ force: true });
});

// ==========================================
// DETALHES DA OBRA E VOLUMES
// ==========================================

function renderDownloadIcon() {
  return `
    <svg viewBox="0 0 24 24" width="23" height="23"
         fill="none" stroke="currentColor"
         stroke-width="2.2" stroke-linecap="round"
         stroke-linejoin="round" aria-hidden="true">
      <path d="M12 3v12" />
      <path d="m6 9 6 6 6-6" />
      <path d="M4 17v3h16v-3" />
    </svg>
  `;
}

function renderPart(file, work, volumeNumber) {
  const partNumber = getPartNumber(file.name);
  const downloadURL = getDownloadURL(file.path);
  const registryId = String(++nextPartId);

  partRegistry.set(registryId, {
    path: file.path,
    name: file.name,
    size: file.size,
    type: isCbrFile(file.name) ? "cbr" : "pdf",
    workId: work.id,
    title: work.title,
    volumeNumber,
    partNumber
  });

  const saved = getProgressEntry(file.path);
  const canResume = saved && saved.page > 1 && saved.page < saved.total;

  const label = canResume
    ? `Continuar parte ${partNumber} · p. ${saved.page}`
    : `Ler parte ${partNumber}`;

  return `
    <div class="part-item">
      <button
        class="read-volume ${isCbrFile(file.name) ? "cbr-read-button" : "pdf-read-button"}"
        type="button"
        data-part-id="${registryId}"
      >${escapeHTML(label)}</button>

      <a
        class="download-volume"
        href="${escapeHTML(downloadURL)}"
        aria-label="Baixar ${escapeHTML(file.name)}"
        title="Baixar arquivo"
      >${renderDownloadIcon()}</a>
    </div>
  `;
}

function renderVolumeSkeleton() {
  volumeGrid.innerHTML = Array.from({ length: 6 }, () => `
    <div class="volume-item skeleton" aria-hidden="true">
      <div class="skeleton-block cover"></div>
      <div class="skeleton-block line"></div>
      <div class="skeleton-block line short"></div>
    </div>
  `).join("");
}

function renderVolumes() {
  if (!activeWork) return;

  const work = WORKS[activeWork];
  const state = workState[activeWork];

  partRegistry.clear();
  nextPartId = 0;

  volumeError.hidden = true;
  retryButton.hidden = true;
  volumeGrid.setAttribute("aria-busy", String(state.status === "loading"));

  if (state.status === "loading") {
    volumeCount.textContent = "Buscando volumes...";
    renderVolumeSkeleton();
    return;
  }

  if (state.status === "error") {
    volumeCount.textContent = "Não foi possível carregar";
    volumeGrid.innerHTML = "";
    volumeError.textContent =
      "Não foi possível carregar os volumes desta obra. Verifique sua conexão e tente novamente.";
    volumeError.hidden = false;
    retryButton.hidden = false;
    return;
  }

  volumeCount.textContent = volumesText(state.volumes.length);

  if (!state.volumes.length) {
    volumeGrid.innerHTML =
      '<p class="loading-message">Nenhum volume encontrado nesta coleção.</p>';
    return;
  }

  volumeGrid.innerHTML = state.volumes.map(volume => `
    <article class="volume-item">

      <div class="volume-cover">
        <span>VOLUME</span>
        <strong>${String(volume.number).padStart(3, "0")}</strong>
      </div>

      <div class="volume-info">
        <h3>
          ${escapeHTML(work.title)}
          Vol. ${String(volume.number).padStart(3, "0")}
        </h3>

        <p>
          ${volume.parts.length}
          ${volume.parts.length === 1 ? "parte" : "partes"}
        </p>

        <div class="volume-actions">
          ${volume.parts.map(file => renderPart(file, work, volume.number)).join("")}
        </div>
      </div>

    </article>
  `).join("");
}

function showWork(id) {
  const work = WORKS[id];

  if (!work) return;

  const isNewWork = activeWork !== id;

  activeWork = id;

  workTitle.textContent = work.title;
  workAuthor.textContent = work.author;
  workSynopsis.textContent = work.synopsis || "";
  setWorkCover(workCover, work);

  document.title = `${work.title} — QuadrinhosGST`;

  workDetails.hidden = false;

  // Se a última tentativa falhou, tenta de novo ao abrir a obra.
  if (workState[id].status === "error") {
    loadWork(id, { force: true });
  } else {
    renderVolumes();
  }

  if (isNewWork) {
    workDetails.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

function hideWork() {
  if (!activeWork) return;

  activeWork = null;
  workDetails.hidden = true;
  partRegistry.clear();
  document.title = BASE_TITLE;
}

// ==========================================
// ROTAS POR HASH (#obra-ID)
// ==========================================

function routeFromHash() {
  const match = location.hash.match(/^#obra-(.+)$/);

  if (match) {
    let id = "";

    try {
      id = decodeURIComponent(match[1]);
    } catch (_) {}

    if (WORKS[id]) {
      showWork(id);
      return;
    }
  }

  hideWork();
}

window.addEventListener("hashchange", routeFromHash);

backButton.addEventListener("click", () => {
  location.hash = "biblioteca";
});

retryButton.addEventListener("click", () => {
  if (activeWork) loadWork(activeWork, { force: true });
});

// ==========================================
// ABRIR LEITORES
// ==========================================

function restoreFocus() {
  // Os botões de volume são redesenhados ao fechar o leitor;
  // os ids se repetem, então dá para achar o mesmo botão de novo.
  if (lastTriggerPartId) {
    const sameButton = volumeGrid.querySelector(
      `[data-part-id="${lastTriggerPartId}"]`
    );

    if (sameButton) {
      sameButton.focus({ preventScroll: true });
      return;
    }
  }

  if (lastTrigger && lastTrigger.isConnected) {
    lastTrigger.focus({ preventScroll: true });
    return;
  }

  const fallback = continueList.querySelector("button");

  if (fallback && !continueSection.hidden) {
    fallback.focus({ preventScroll: true });
  }
}

function openPart(part, trigger = null) {
  lastTrigger = trigger;
  lastTriggerPartId = trigger?.dataset?.partId || null;

  const saved = getProgressEntry(part.path);

  const startPage =
    saved && saved.page > 1 && saved.page < saved.total ? saved.page : 1;

  if (startPage > 1) showToast(`Retomando da página ${startPage}`);

  const onPageChange = (page, total) => {
    saveProgress(part.path, {
      name: part.name,
      size: part.size,
      type: part.type,
      workId: part.workId,
      title: part.title,
      volumeNumber: part.volumeNumber,
      partNumber: part.partNumber,
      page,
      total
    });
  };

  const onClose = () => {
    activeReaderType = null;
    renderContinue();

    // Atualiza o rótulo "Continuar parte" dos botões da obra aberta.
    if (activeWork && workState[activeWork].status === "ready") {
      renderVolumes();
    }

    restoreFocus();
  };

  activeReaderType = part.type;

  if (part.type === "cbr") {
    openCbrReader({
      file: { name: part.name, path: part.path, size: part.size },
      title: part.title,
      startPage,
      onPageChange,
      onClose
    });
  } else {
    openPdfReader({
      url: getFileURL(part.path),
      downloadUrl: getDownloadURL(part.path),
      title: part.title,
      fileName: part.name,
      startPage,
      onPageChange,
      onClose
    });
  }
}

volumeGrid.addEventListener("click", event => {
  const button = event.target.closest("[data-part-id]");

  if (!button) return;

  const part = partRegistry.get(button.dataset.partId);

  if (part) openPart(part, button);
});

// ==========================================
// CONTINUAR LENDO
// ==========================================

function renderContinue() {
  const items = listRecentProgress(6)
    .filter(item => item.total && item.page < item.total)
    .slice(0, 3);

  continueSection.hidden = items.length === 0;

  continueList.innerHTML = items.map(item => {
    const percent = Math.round((item.page / item.total) * 100);

    const volumeLabel = item.volumeNumber
      ? ` · Vol. ${String(item.volumeNumber).padStart(3, "0")}`
      : "";

    return `
      <article class="continue-card">
        <div class="continue-info">
          <span class="continue-title">${escapeHTML(item.title || item.name)}${volumeLabel}</span>
          <span class="continue-meta">
            Parte ${escapeHTML(item.partNumber || 1)} ·
            Página ${item.page} de ${item.total}
          </span>
          <div class="continue-bar" aria-hidden="true">
            <span style="width:${percent}%"></span>
          </div>
        </div>

        <button
          class="continue-button"
          type="button"
          data-continue-path="${escapeHTML(item.path)}"
        >Continuar</button>

        <button
          class="continue-remove"
          type="button"
          data-remove-path="${escapeHTML(item.path)}"
          aria-label="Remover ${escapeHTML(item.title || item.name)} da lista"
          title="Remover da lista"
        >✕</button>
      </article>
    `;
  }).join("");
}

continueList.addEventListener("click", event => {
  const removeButton = event.target.closest("[data-remove-path]");

  if (removeButton) {
    removeProgress(removeButton.dataset.removePath);
    renderContinue();

    if (activeWork && workState[activeWork].status === "ready") {
      renderVolumes();
    }

    return;
  }

  const continueButton = event.target.closest("[data-continue-path]");

  if (!continueButton) return;

  const entry = getProgressEntry(continueButton.dataset.continuePath);

  if (entry) openPart(entry, continueButton);
});

// ==========================================
// MENU MOBILE
// ==========================================

function setMenuOpen(open) {
  navigation.classList.toggle("active", open);
  menuButton.setAttribute("aria-expanded", String(open));
  menuButton.setAttribute("aria-label", open ? "Fechar menu" : "Abrir menu");
}

menuButton.addEventListener("click", () => {
  setMenuOpen(!navigation.classList.contains("active"));
});

navigation.querySelectorAll("a").forEach(link => {
  link.addEventListener("click", () => setMenuOpen(false));
});

document.addEventListener("keydown", event => {
  if (event.key === "Escape" && navigation.classList.contains("active")) {
    setMenuOpen(false);
    menuButton.focus();
  }
});

document.addEventListener("click", event => {
  if (
    navigation.classList.contains("active") &&
    !navigation.contains(event.target) &&
    !menuButton.contains(event.target)
  ) {
    setMenuOpen(false);
  }
});

// ==========================================
// BOTÃO VOLTAR DO ANDROID (CAPACITOR)
 // ==========================================

async function setupAndroidBackButton() {
  // O site continua funcionando normalmente no navegador.
  // Este listener é ativado somente dentro do aplicativo Android.
  if (window.Capacitor?.getPlatform?.() !== "android") return;

  try {
    // Carrega o plugin App sem exigir um bundler no projeto estático.
    const { App } = await import(
      "https://cdn.jsdelivr.net/npm/@capacitor/app@8.0.0/+esm"
    );

    await App.addListener("backButton", ({ canGoBack }) => {
      // Primeiro: se um leitor estiver aberto, fecha apenas o leitor.
      if (activeReaderType === "cbr") {
        closeCbrReader();
        return;
      }

      if (activeReaderType === "pdf") {
        closePdfReader();
        return;
      }

      // Fora do leitor, mantém a navegação normal do aplicativo.
      if (canGoBack) {
        window.history.back();
      } else {
        App.exitApp();
      }
    });
  } catch (error) {
    console.error("Não foi possível configurar o botão voltar:", error);
  }
}

setupAndroidBackButton();

// ==========================================
// APLICATIVO INSTALÁVEL (PWA)
// ==========================================

if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(error => {
      console.warn("Service worker não registrado:", error);
    });
  });
}

// ==========================================
// INICIALIZAR
// ==========================================

renderContinue();
renderCatalog({ force: true });
routeFromHash();
loadAllWorks();
