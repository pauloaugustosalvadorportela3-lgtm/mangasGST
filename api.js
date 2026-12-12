// ==========================================
// API — Supabase Storage
// ==========================================

import { readJSON, writeJSON } from "./utils.js";

const SUPABASE_URL = "https://nrupuekyejolokhyffln.supabase.co";
const SUPABASE_KEY = "sb_publishable_YirVPPQVVxNnrOvyloaiKQ_lTACszqI";
const BUCKET = "mangas";

const PAGE_SIZE = 100;
const CACHE_TTL = 10 * 60 * 1000; // 10 minutos
const REQUEST_TIMEOUT = 20000; // 20 segundos

// ------------------------------------------
// URLs
// ------------------------------------------

export function getFileURL(filePath) {
  const encodedPath = String(filePath)
    .split("/")
    .map(part => encodeURIComponent(part))
    .join("/");

  return `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${encodedPath}`;
}

export function getDownloadURL(filePath) {
  return `${getFileURL(filePath)}?download`;
}

// ------------------------------------------
// Nomes de arquivos
// ------------------------------------------

export function getVolumeNumber(name) {
  const fileName = String(name);
  const volumeMatch = fileName.match(/vol(?:ume)?[\s._-]*0*(\d+)/i);

  if (volumeMatch) return Number(volumeMatch[1]);

  const numberMatch = fileName.match(/(\d+)/);
  return numberMatch ? Number(numberMatch[1]) : 9999;
}

export function getPartNumber(name) {
  const match = String(name).match(/(?:parte|part)[\s._-]*0*(\d+)/i);
  return match ? Number(match[1]) : 1;
}

export function isCbrFile(fileName) {
  return /\.cbr$/i.test(String(fileName));
}

// ------------------------------------------
// Requisições
// ------------------------------------------

async function fetchWithTimeout(url, options = {}, timeout = REQUEST_TIMEOUT) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);

  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchStorageFiles(prefix) {
  const allFiles = [];
  let offset = 0;

  while (true) {
    const response = await fetchWithTimeout(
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
          sortBy: { column: "name", order: "asc" }
        })
      }
    );

    if (!response.ok) {
      throw new Error(`Erro ao acessar ${prefix}: ${response.status}`);
    }

    const files = await response.json();
    allFiles.push(...files);

    if (files.length < PAGE_SIZE) break;

    offset += PAGE_SIZE;
  }

  return allFiles
    .filter(file => file.name && /\.(pdf|cbr)$/i.test(file.name))
    .map(file => ({
      name: file.name,
      path: file.name.startsWith(prefix) ? file.name : prefix + file.name,
      size: file.metadata?.size ?? 0
    }));
}

// Lista os arquivos de uma pasta, com cache de sessão.
// Se a rede falhar e existir cache antigo, usa o cache.
export async function listStorageFiles(prefix, { force = false } = {}) {
  const cacheKey = `quadrinhosgst:files:v1:${prefix}`;
  const cached = readJSON(cacheKey, null, "session");
  const isFresh =
    cached &&
    Array.isArray(cached.files) &&
    Date.now() - cached.time < CACHE_TTL;

  if (isFresh && !force) return cached.files;

  try {
    const files = await fetchStorageFiles(prefix);
    writeJSON(cacheKey, { time: Date.now(), files }, "session");
    return files;
  } catch (error) {
    if (cached && Array.isArray(cached.files)) return cached.files;
    throw error;
  }
}

// Baixa um arquivo mostrando o progresso.
export async function downloadWithProgress(
  url,
  { signal, expectedSize = 0, onProgress } = {}
) {
  const response = await fetch(url, { signal });

  if (!response.ok) {
    throw new Error(`O Supabase respondeu com o erro ${response.status}.`);
  }

  const total =
    Number(response.headers.get("content-length")) || expectedSize || 0;

  if (!response.body || !response.body.getReader) {
    return await response.blob();
  }

  const reader = response.body.getReader();
  const chunks = [];
  let received = 0;

  while (true) {
    const { done, value } = await reader.read();

    if (done) break;

    chunks.push(value);
    received += value.length;

    if (onProgress) onProgress(received, total);
  }

  return new Blob(chunks, {
    type: response.headers.get("content-type") || ""
  });
}

// ------------------------------------------
// Agrupar volumes e partes
// ------------------------------------------

export function groupVolumes(files) {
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
        const difference = getPartNumber(a.name) - getPartNumber(b.name);

        return (
          difference ||
          a.name.localeCompare(b.name, "pt-BR", { numeric: true })
        );
      })
    }))
    .sort((a, b) => a.number - b.number);
}
