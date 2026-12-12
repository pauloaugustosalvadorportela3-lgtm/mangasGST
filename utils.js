// ==========================================
// UTILITÁRIOS COMPARTILHADOS — QuadrinhosGST
// ==========================================

export function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[character]);
}

// Minúsculas e sem acentos, para busca tolerante ("fenix" acha "Fênix").
export function normalizeText(value) {
  return String(value ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

export function debounce(callback, delay = 150) {
  let timer;

  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => callback(...args), delay);
  };
}

export function formatFileSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// ------------------------------------------
// Armazenamento seguro (nunca lança erro)
// ------------------------------------------

function getStorage(kind) {
  return kind === "session" ? window.sessionStorage : window.localStorage;
}

export function readJSON(key, fallback, kind = "local") {
  try {
    const raw = getStorage(kind).getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (_) {
    return fallback;
  }
}

export function writeJSON(key, value, kind = "local") {
  try {
    getStorage(kind).setItem(key, JSON.stringify(value));
    return true;
  } catch (_) {
    return false;
  }
}

// ------------------------------------------
// Aviso rápido na parte de baixo da tela
// ------------------------------------------

let toastTimer = null;

export function showToast(message, duration = 2600) {
  let toast = document.getElementById("toast");

  if (!toast) {
    toast = document.createElement("div");
    toast.id = "toast";
    toast.className = "toast";
    toast.setAttribute("role", "status");
    toast.setAttribute("aria-live", "polite");
    document.body.appendChild(toast);
  }

  toast.textContent = message;
  toast.classList.add("visible");

  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.classList.remove("visible");
  }, duration);
}

// ------------------------------------------
// Foco preso dentro de um modal (acessibilidade)
// ------------------------------------------

const FOCUSABLE = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])"
].join(",");

export function trapFocus(container, initialFocus = null) {
  function handleKeydown(event) {
    if (event.key !== "Tab") return;

    const items = Array.from(container.querySelectorAll(FOCUSABLE))
      .filter(element => element.getClientRects().length > 0);

    if (!items.length) {
      event.preventDefault();
      return;
    }

    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;

    if (!container.contains(active)) {
      event.preventDefault();
      first.focus();
    } else if (event.shiftKey && active === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  document.addEventListener("keydown", handleKeydown);

  if (initialFocus) {
    initialFocus.focus({ preventScroll: true });
  }

  return () => document.removeEventListener("keydown", handleKeydown);
}

// ------------------------------------------
// Migração do nome antigo (mangasGST → QuadrinhosGST)
// Copia progresso, favoritos e modo de leitura salvos antes da troca de nome.
// ------------------------------------------
(function migrateLegacyStorage() {
  const legacyKeys = {
    "mangasgst:progress:v1": "quadrinhosgst:progress:v1",
    "mangasgst:favorites:v1": "quadrinhosgst:favorites:v1",
    "mangasgst-reading-direction": "quadrinhosgst-reading-direction"
  };

  try {
    for (const [oldKey, newKey] of Object.entries(legacyKeys)) {
      const value = localStorage.getItem(oldKey);
      if (value !== null && localStorage.getItem(newKey) === null) {
        localStorage.setItem(newKey, value);
      }
      localStorage.removeItem(oldKey);
    }
  } catch {
    // localStorage indisponível: nada a migrar.
  }
})();
