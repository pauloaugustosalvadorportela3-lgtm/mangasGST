
/* ==========================================
   MANGASGST
   Catálogo + Supabase + Volumes divididos
========================================== */

// ==========================================
// CONFIGURAÇÃO SUPABASE
// ==========================================

const SUPABASE_URL = "https://nrupuekyejolokhyffln.supabase.co";
const SUPABASE_KEY = "sb_publishable_YirVPPQVVxNnrOvyloaiKQ_lTACszqI";
const BUCKET = "mangas";

// ==========================================
// ELEMENTOS
// ==========================================

const volumeGrid = document.getElementById("volumeGrid");
const workDetails = document.getElementById("workDetails");
const volumeCount = document.getElementById("volumeCount");
const libraryCount = document.getElementById("libraryCount");

const searchInput = document.getElementById("searchInput");
const catalogGrid = document.getElementById("catalogGrid");

// ==========================================
// ESTADO
// ==========================================

let activeWork = null;

let workFiles = {
  VAGABOND: [],
  BERSERK: []
};

let workVolumes = {
  VAGABOND: [],
  BERSERK: []
};

// ==========================================
// FUNÇÕES AUXILIARES
// ==========================================

function escapeHTML(text) {
  return String(text).replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function getFileURL(filePath) {
  const encodedPath = filePath
    .split("/")
    .map(part => encodeURIComponent(part))
    .join("/");

  return `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${encodedPath}`;
}

// Identificar número do volume
function getVolumeNumber(name) {
  const match = name.match(
    /vol(?:ume)?[\s._-]*0*(\d+)|(?:^|[\s._-])0*(\d+)(?=[\s._-]*(?:parte|part|\.pdf|$))/i
  );

  if (!match) return 9999;

  return Number(match[1] || match[2]);
}

// Identificar número da parte
function getPartNumber(name) {
  const match = name.match(
    /parte[\s._-]*0*(\d+)/i
  );

  return match ? Number(match[1]) : 1;
}

// ==========================================
// BUSCAR ARQUIVOS NO SUPABASE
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
        prefix: prefix,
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
    throw new Error(
      `Erro ao buscar arquivos: ${response.status}`
    );
  }

  const files = await response.json();

  return files
    .filter(file => file.name && /\.pdf$/i.test(file.name))
    .map(file => ({
      ...file,
      path: file.name.startsWith(prefix)
        ? file.name
        : prefix + file.name
    }));
}

// ==========================================
// ORGANIZAR VOLUMES E PARTES
// ==========================================

function groupVolumes(files) {
  const groups = {};

  files.forEach(file => {
    const volumeNumber = getVolumeNumber(file.name);

    if (volumeNumber === 9999) {
      console.warn("Arquivo sem número de volume:", file.name);
      return;
    }

    if (!groups[volumeNumber]) {
      groups[volumeNumber] = {
        number: volumeNumber,
        parts: []
      };
    }

    groups[volumeNumber].parts.push(file);
  });

  return Object.values(groups)
    .map(volume => ({
      ...volume,
      parts: volume.parts.sort(
        (a, b) =>
          getPartNumber(a.name) - getPartNumber(b.name)
      )
    }))
    .sort((a, b) => a.number - b.number);
}

// ==========================================
// CARREGAR AS DUAS OBRAS
// ==========================================

async function loadVolumes() {
  try {
    volumeGrid.innerHTML =
      "<p>Carregando biblioteca...</p>";

    const [vagabondFiles, berserkFiles] =
      await Promise.all([
        listStorageFiles(""),
        listStorageFiles("BERSERK/")
      ]);

    // Vagabond fica na raiz do bucket
    workFiles.VAGABOND = vagabondFiles;

    // Berserk fica dentro da pasta BERSERK
    workFiles.BERSERK = berserkFiles;

    // Agrupar partes
    workVolumes.VAGABOND =
      groupVolumes(workFiles.VAGABOND);

    workVolumes.BERSERK =
      groupVolumes(workFiles.BERSERK);

    // Atualizar contadores
    document.getElementById("vagabondStatus").textContent =
      `${workVolumes.VAGABOND.length} volumes disponíveis`;

    document.getElementById("berserkStatus").textContent =
      `${workVolumes.BERSERK.length} volumes disponíveis`;

    libraryCount.textContent = "2 obras";

    console.log("Vagabond:", workVolumes.VAGABOND);
    console.log("Berserk:", workVolumes.BERSERK);

    // Atualizar tela se uma obra já estiver aberta
    if (activeWork) {
      renderVolumes();
    }

  } catch (error) {
    console.error("Erro ao carregar biblioteca:", error);

    volumeGrid.innerHTML =
      "<p>Não foi possível carregar os volumes. Confira a conexão com o Supabase.</p>";
  }
}

// ==========================================
// ABRIR DETALHES DE UMA OBRA
// ==========================================

function openWork(work) {
  activeWork = work;

  const information = {
    VAGABOND: {
      title: "Vagabond",
      author: "Takehiko Inoue",
      synopsis:
        "Inspirado na vida do lendário espadachim Miyamoto Musashi, Vagabond acompanha uma jornada de amadurecimento e descoberta."
    },

    BERSERK: {
      title: "Berserk",
      author: "Kentaro Miura",
      synopsis:
        "A jornada de Guts em um mundo marcado por conflitos, mistérios e forças sobrenaturais."
    }
  };

  const selected = information[work];

  if (!selected) return;

  workDetails.querySelector(
    ".work-information h2"
  ).textContent = selected.title;

  workDetails.querySelector(
    ".work-information > p"
  ).textContent = selected.author;

  workDetails.querySelector(
    ".work-synopsis"
  ).textContent = selected.synopsis;

  workDetails.querySelector(
    ".work-cover-placeholder"
  ).textContent = selected.title.toUpperCase();

  workDetails.hidden = false;

  renderVolumes();

  workDetails.scrollIntoView({
    behavior: "smooth",
    block: "start"
  });
}

// ==========================================
// EXIBIR VOLUMES
// ==========================================

function renderVolumes() {
  if (!activeWork) return;

  const volumes = workVolumes[activeWork] || [];

  const title = activeWork === "BERSERK"
    ? "Berserk"
    : "Vagabond";

  volumeCount.textContent =
    `${volumes.length} volumes disponíveis`;

  if (volumes.length === 0) {
    volumeGrid.innerHTML =
      "<p>Nenhum volume encontrado nesta coleção.</p>";
    return;
  }

  volumeGrid.innerHTML = volumes.map(volume => `
    <article class="volume-item">

      <div class="volume-cover">
        <span>VOLUME</span>
        <strong>
          ${String(volume.number).padStart(2, "0")}
        </strong>
      </div>

      <div class="volume-info">

        <h3>
          ${escapeHTML(title)}
          Vol. ${String(volume.number).padStart(2, "0")}
        </h3>

        <p>
          ${volume.parts.length} parte(s)
        </p>

        <div class="volume-actions">

          ${volume.parts.map((file, index) => `
            <div class="part-item">

              <a
                class="read-volume"
                href="${getFileURL(file.path)}"
                target="_blank"
                rel="noopener noreferrer"
              >
                Ler parte ${getPartNumber(file.name)}
              </a>

              <a
                class="download-volume"
                href="${getFileURL(file.path)}?download"
                aria-label="Baixar parte ${getPartNumber(file.name)}"
                title="Baixar parte ${getPartNumber(file.name)}"
              >
                <svg
                  viewBox="0 0 24 24"
                  width="23"
                  height="23"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <path d="M12 3v12"/>
                  <path d="m6 9 6 6 6-6"/>
                  <path d="M4 17v3h16v-3"/>
                </svg>
              </a>

            </div>
          `).join("")}

        </div>
      </div>
    </article>
  `).join("");
}

// ==========================================
// BOTÕES DAS OBRAS
// ==========================================

document.getElementById("openVagabond")
  .addEventListener("click", () => {
    openWork("VAGABOND");
  });

document.getElementById("openBerserk")
  .addEventListener("click", () => {
    openWork("BERSERK");
  });

// ==========================================
// VOLTAR AO CATÁLOGO
// ==========================================

document.getElementById("backToCatalog")
  .addEventListener("click", () => {
    workDetails.hidden = true;
    activeWork = null;

    document.getElementById("biblioteca")
      .scrollIntoView({
        behavior: "smooth"
      });
  });

// ==========================================
// PESQUISA DO CATÁLOGO
// ==========================================

function filterCatalog() {
  const search = searchInput.value
    .toLowerCase()
    .trim();

  const activeCategory = document.querySelector(
    ".category-button.active"
  );

  const category = activeCategory
    ? activeCategory.dataset.category
    : "all";

  const cards = catalogGrid.querySelectorAll(".manga-card");

  let visibleCount = 0;

  cards.forEach(card => {
    const title = card.dataset.title.toLowerCase();
    const cardCategory = card.dataset.category;

    const matchesSearch = title.includes(search);

    const matchesCategory =
      category === "all" ||
      category === cardCategory;

    const visible = matchesSearch && matchesCategory;

    card.hidden = !visible;

    if (visible) visibleCount++;
  });

  libraryCount.textContent =
    `${visibleCount} ${visibleCount === 1 ? "obra" : "obras"}`;
}

searchInput.addEventListener("input", filterCatalog);

// ==========================================
// FILTROS DE CATEGORIA
// ==========================================

document.querySelectorAll(".category-button")
  .forEach(button => {
    button.addEventListener("click", () => {

      document.querySelectorAll(".category-button")
        .forEach(item => item.classList.remove("active"));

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
    link.addEventListener("click", () => {
      navigation.classList.remove("active");
    });
  });
}

// ==========================================
// INICIALIZAR
// ==========================================

loadVolumes();
