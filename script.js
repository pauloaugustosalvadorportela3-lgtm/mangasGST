
import { Archive } from "https://esm.sh/libarchive.js@2.0.2";

// ==========================================
// MANGASGST
// Catálogo + Supabase + Paginação automática
// ==========================================

// Inicializar biblioteca de arquivos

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

let workFiles = Object.fromEntries(
  Object.keys(WORKS).map(key => [key, []])
);

let workVolumes = Object.fromEntries(
  Object.keys(WORKS).map(key => [key, []])
);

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

// Criar endereço público do arquivo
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

  const volumeMatch = fileName.match(
    /vol(?:ume)?[\s._-]*0*(\d+)/i
  );

  if (volumeMatch) {
    return Number(volumeMatch[1]);
  }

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
          prefix: prefix,
          limit: PAGE_SIZE,
          offset: offset,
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

    console.log(
      `Lote encontrado em ${prefix}:`,
      files.length,
      "arquivos"
    );

    allFiles.push(...files);

    if (files.length < PAGE_SIZE) {
      break;
    }

    offset += PAGE_SIZE;
  }

  console.log(
    `TOTAL ENCONTRADO EM ${prefix}:`,
    allFiles.length
  );

  return allFiles
    .filter(file =>
      file.name &&
      /\.pdf$/i.test(file.name)
    )
    .map(file => {
      const path = file.name.startsWith(prefix)
        ? file.name
        : prefix + file.name;

      return {
        ...file,
        path
      };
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

    const works = Object.keys(WORKS);

    const results = await Promise.all(
      works.map(key =>
        listStorageFiles(WORKS[key].folder)
      )
    );

    works.forEach((key, index) => {
      workFiles[key] = results[index];

      workVolumes[key] = groupVolumes(
        results[index]
      );

      const status = document.getElementById(
        `${key.toLowerCase()}Status`
      );

      if (status) {
        status.textContent =
          `${workVolumes[key].length} volumes disponíveis`;
      }

      console.log(
        `${WORKS[key].title}:`,
        workVolumes[key]
      );

      console.log(
        "TOTAL DE PDFs:",
        key,
        workFiles[key].length
      );
    });

    libraryCount.textContent =
      `${works.length} obras`;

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

  workDetails.querySelector(
    ".work-information h2"
  ).textContent = selected.title;

  workDetails.querySelector(
    ".work-information > p"
  ).textContent = selected.author;

  const synopsis = {
    WATCHMEN:
  "Em uma realidade alternativa onde super-heróis fazem parte da sociedade, o assassinato de um antigo vigilante leva um grupo de heróis a investigar uma conspiração que ameaça mudar o destino do mundo. Uma das graphic novels mais marcantes da história dos quadrinhos.",
    
    GUERRA_SECRETAS:
      "Quando heróis e vilões de diferentes realidades são transportados para o Mundo de Batalha, eles são obrigados a enfrentar conflitos que podem mudar o destino de todo o multiverso. Uma das histórias mais marcantes da Marvel.",

    BATMAN_ABSOLUTO:
      "Bruce Wayne vive em uma realidade alternativa, onde sua origem e seu caminho para se tornar o Batman são completamente diferentes. Nesta nova versão, ele enfrenta uma Gotham marcada pela violência e pela corrupção.",

    NANA:
      "Duas jovens com o mesmo nome se encontram em Tóquio e têm suas vidas conectadas pela música, amizade e escolhas pessoais.",

    INVENCIVEL:
      "Mark Grayson tenta equilibrar sua vida comum com as responsabilidades de ser um super-herói.",

    THE_AMAZING_SPIDERMAN:
      "Peter Parker enfrenta desafios pessoais enquanto protege Nova York como o Homem-Aranha.",

    VAGABOND:
      "Inspirado na vida do lendário espadachim Miyamoto Musashi, Vagabond acompanha uma jornada de amadurecimento e descoberta.",

    BERSERK:
      "A jornada de Guts em um mundo marcado por conflitos, mistérios e forças sobrenaturais."
  };

  workDetails.querySelector(
    ".work-synopsis"
  ).textContent = synopsis[work] || "";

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
          ${String(volume.number).padStart(3, "0")}
        </strong>
      </div>

      <div class="volume-info">

        <h3>
          ${escapeHTML(title)}
          Vol. ${String(volume.number).padStart(3, "0")}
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

document.getElementById("openWatchmen")
  .addEventListener("click", () => {
    openWork("WATCHMEN");
  });

document.getElementById("openBerserk")
  .addEventListener("click", () => {
    openWork("BERSERK");
  });

document.getElementById("openNana")
  .addEventListener("click", () => {
    openWork("NANA");
  });

document.getElementById("openInvencivel")
  .addEventListener("click", () => {
    openWork("INVENCIVEL");
  });

document.getElementById("openTheAmazingSpiderman")
  .addEventListener("click", () => {
    openWork("THE_AMAZING_SPIDERMAN");
  });

document.getElementById("openBatmanAbsoluto")
  .addEventListener("click", () => {
    openWork("BATMAN_ABSOLUTO");
  });

document.getElementById("openGuerraSecretas")
  .addEventListener("click", () => {
    openWork("GUERRA_SECRETAS");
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
// TESTE TEMPORÁRIO DE ARQUIVO CBR
// ==========================================

const cbrTestInput = document.getElementById("cbrTestFile");
const cbrTestStatus = document.getElementById("cbrTestStatus");

if (cbrTestInput && cbrTestStatus) {
  cbrTestInput.addEventListener("change", async () => {
    const file = cbrTestInput.files[0];

    if (!file) return;

    cbrTestStatus.textContent = "Abrindo arquivo...";

    try {
      console.log("Teste CBR iniciado:", file.name, file.size);

      const archive = await Archive.open(file);

      cbrTestStatus.textContent =
        "Arquivo aberto! Verificando conteúdo...";
const entries = await archive.getFilesArray();

cbrTestStatus.textContent =
  "Extraindo imagens do CBR...";

const extracted = await archive.extractFiles();

const extractedFiles = [];

function collectFiles(value, path = "") {
  if (value instanceof File) {
    extractedFiles.push({
      file: value,
      path: path
    });
    return;
  }

  if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      collectFiles(
        child,
        path ? `${path}/${key}` : key
      );
    }
  }
}

collectFiles(extracted);

const imagens = extractedFiles.filter(item =>
  /\.(jpg|jpeg|png|webp|gif)$/i.test(item.path)
);

cbrTestStatus.innerHTML =
  "✅ EXTRAÇÃO CONCLUÍDA!<br>" +
  "Arquivos listados: " + entries.length + "<br>" +
  "Arquivos extraídos: " + extractedFiles.length + "<br>" +
  "Imagens extraídas: " + imagens.length +
  "<br><br>" +
  imagens.slice(0, 5).map(item =>
    item.path.split("/").pop()
  ).join("<br>");

console.log("Arquivos extraídos:", extractedFiles);
console.log("Imagens extraídas:", imagens);

    } catch (error) {
      console.error("Erro no teste CBR:", error);

      cbrTestStatus.textContent =
        "❌ Não foi possível abrir o CBR: " +
        (error.message || error);
    }
  });
}
// ==========================================
// INICIALIZAR SITE
// ==========================================

loadVolumes();
