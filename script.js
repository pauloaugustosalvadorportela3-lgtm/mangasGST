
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

// Pastas das obras
const WORKS = {
   NANA: {
  title: "NANA",
  author: "Ai Yazawa",
  folder: "NANA/"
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

// Criar endereço público do PDF
function getFileURL(filePath) {
  const encodedPath = filePath
    .split("/")
    .map(part => encodeURIComponent(part))
    .join("/");

  return `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${encodedPath}`;
}

// Identificar o número do volume
function getVolumeNumber(name) {
  const fileName = String(name);

  // Primeiro tenta encontrar VOL.01 ou VOLUME 01
  const volumeMatch = fileName.match(
    /vol(?:ume)?[\s._-]*0*(\d+)/i
  );

  if (volumeMatch) {
    return Number(volumeMatch[1]);
  }

  // Se não houver VOL, pega o primeiro número do nome
  const numberMatch = fileName.match(/(\d+)/);

  return numberMatch
    ? Number(numberMatch[1])
    : 9999;
}

// Identificar o número da parte
function getPartNumber(name) {
  const match = String(name).match(
    /(?:parte|part)[\s._-]*0*(\d+)/i
  );

  return match ? Number(match[1]) : 1;
}

// ==========================================
// BUSCAR ARQUIVOS NO SUPABASE
// ==========================================

async function listStorageFiles(prefix) {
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
      `Erro ao acessar ${prefix}: ${response.status}`
    );
  }

  const files = await response.json();

  return files
    .filter(file =>
      file.name &&
      /\.pdf$/i.test(file.name)
    )
    .map(file => ({
      ...file,

      // Evita repetir o nome da pasta no caminho
      path: file.name.startsWith(prefix)
        ? file.name
        : prefix + file.name
    }));
}

// ==========================================
// AGRUPAR VOLUMES E PARTES
// ==========================================

function groupVolumes(files) {
  const groups = {};

  files.forEach(file => {
    const number = getVolumeNumber(file.name);

    if (number === 9999) {
      console.warn(
        "Arquivo sem número de volume:",
        file.name
      );
      return;
    }

    if (!groups[number]) {
      groups[number] = {
        number: number,
        parts: []
      };
    }

    groups[number].parts.push(file);
  });

  return Object.values(groups)
    .map(volume => ({
      ...volume,

      parts: volume.parts.sort(
        (a, b) =>
          getPartNumber(a.name) -
          getPartNumber(b.name)
      )
    }))
    .sort((a, b) => a.number - b.number);
}

// ==========================================
// CARREGAR AS OBRAS
// ==========================================

async function loadVolumes() {
  try {
    volumeGrid.innerHTML =
      "<p>Carregando biblioteca...</p>";

    const [vagabondFiles, berserkFiles] =
      await Promise.all([
        listStorageFiles(WORKS.VAGABOND.folder),
        listStorageFiles(WORKS.BERSERK.folder)
      ]);

    // Guardar arquivos de cada obra
    workFiles.VAGABOND = vagabondFiles;
    workFiles.BERSERK = berserkFiles;

    // Organizar volumes
    workVolumes.VAGABOND =
      groupVolumes(vagabondFiles);

    workVolumes.BERSERK =
      groupVolumes(berserkFiles);

    // Atualizar contadores dos cards
    document.getElementById("vagabondStatus").textContent =
      `${workVolumes.VAGABOND.length} volumes disponíveis`;

    document.getElementById("berserkStatus").textContent =
      `${workVolumes.BERSERK.length} volumes disponíveis`;

    // Atualizar contador do catálogo
    libraryCount.textContent = "2 obras";

    console.log(
      "Vagabond:",
      workVolumes.VAGABOND
    );

    console.log(
      "Berserk:",
      workVolumes.BERSERK
    );

    // Se uma coleção estiver aberta, atualizar
    if (activeWork) {
      renderVolumes();
    }

  } catch (error) {
    console.error(
      "Erro ao carregar biblioteca:",
      error
    );

    volumeGrid.innerHTML =
      "<p>Erro ao carregar os volumes. Verifique o Supabase.</p>";
  }
}

// ==========================================
// ABRIR DETALHES DA OBRA
// ==========================================

function openWork(work) {
  const selected = WORKS[work];

  if (!selected) return;

  activeWork = work;

  // Atualizar informações da obra
  workDetails.querySelector(
    ".work-information h2"
  ).textContent = selected.title;

  workDetails.querySelector(
    ".work-information > p"
  ).textContent = selected.author;

  const synopsis = {
    VAGABOND:
      "Inspirado na vida do lendário espadachim Miyamoto Musashi, Vagabond acompanha uma jornada de amadurecimento e descoberta.",

    BERSERK:
      "A jornada de Guts em um mundo marcado por conflitos, mistérios e forças sobrenaturais."
  };

  workDetails.querySelector(
    ".work-synopsis"
  ).textContent = synopsis[work];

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

  const title = WORKS[activeWork].title;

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
          ${volume.parts.length}
          ${volume.parts.length === 1 ? "parte" : "partes"}
        </p>

        <div class="volume-actions">

          ${volume.parts.map(file => `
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

document.getElementById("openNana")
  .addEventListener("click", () => {
    openWork("NANA");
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
// PESQUISA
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

  const cards = catalogGrid.querySelectorAll(
    ".manga-card"
  );

  let visibleCount = 0;

  cards.forEach(card => {
    const title = card.dataset.title.toLowerCase();

    const cardCategory = card.dataset.category;

    const matchesSearch = title.includes(search);

    const matchesCategory =
      category === "all" ||
      category === cardCategory;

    const visible =
      matchesSearch && matchesCategory;

    card.hidden = !visible;

    if (visible) {
      visibleCount++;
    }
  });

  libraryCount.textContent =
    `${visibleCount} ${visibleCount === 1 ? "obra" : "obras"}`;
}

searchInput.addEventListener(
  "input",
  filterCatalog
);

// ==========================================
// FILTROS DE CATEGORIA
// ==========================================

document.querySelectorAll(".category-button")
  .forEach(button => {

    button.addEventListener("click", () => {

      document.querySelectorAll(".category-button")
        .forEach(item => {
          item.classList.remove("active");
        });

      button.classList.add("active");

      filterCatalog();
    });
  });

// ==========================================
// MENU MOBILE
// ==========================================

const menuButton =
  document.getElementById("menuButton");

const navigation =
  document.querySelector(".navigation");

if (menuButton && navigation) {

  menuButton.addEventListener("click", () => {
    navigation.classList.toggle("active");
  });

  navigation.querySelectorAll("a")
    .forEach(link => {

      link.addEventListener("click", () => {
        navigation.classList.remove("active");
      });
    });
}

// ==========================================
// INICIALIZAR SITE
// ==========================================

loadVolumes();
