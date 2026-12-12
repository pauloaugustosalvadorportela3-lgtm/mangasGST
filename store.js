// ==========================================
// ARMAZENAMENTO LOCAL — progresso e favoritos
// ==========================================

import { readJSON, writeJSON } from "./utils.js";

const PROGRESS_KEY = "quadrinhosgst:progress:v1";
const FAVORITES_KEY = "quadrinhosgst:favorites:v1";
const MAX_PROGRESS_ENTRIES = 40;

// ------------------------------------------
// Progresso de leitura (um registro por arquivo)
// ------------------------------------------

function readProgress() {
  const data = readJSON(PROGRESS_KEY, {});
  return data && typeof data === "object" && !Array.isArray(data) ? data : {};
}

export function getProgressEntry(path) {
  return readProgress()[path] || null;
}

export function saveProgress(path, data) {
  const all = readProgress();

  all[path] = { ...(all[path] || {}), ...data, path, updated: Date.now() };

  // Mantém apenas os registros mais recentes.
  const entries = Object.entries(all)
    .sort((a, b) => (b[1].updated || 0) - (a[1].updated || 0))
    .slice(0, MAX_PROGRESS_ENTRIES);

  writeJSON(PROGRESS_KEY, Object.fromEntries(entries));
}

export function removeProgress(path) {
  const all = readProgress();
  delete all[path];
  writeJSON(PROGRESS_KEY, all);
}

export function listRecentProgress(limit = 3) {
  return Object.values(readProgress())
    .sort((a, b) => (b.updated || 0) - (a.updated || 0))
    .slice(0, limit);
}

// ------------------------------------------
// Favoritos
// ------------------------------------------

function readFavorites() {
  const data = readJSON(FAVORITES_KEY, []);
  return Array.isArray(data) ? data : [];
}

export function isFavorite(workId) {
  return readFavorites().includes(workId);
}

// Alterna o favorito e devolve o novo estado (true = favoritado).
export function toggleFavorite(workId) {
  const favorites = readFavorites();
  const index = favorites.indexOf(workId);

  if (index >= 0) {
    favorites.splice(index, 1);
  } else {
    favorites.push(workId);
  }

  writeJSON(FAVORITES_KEY, favorites);

  return index < 0;
}
