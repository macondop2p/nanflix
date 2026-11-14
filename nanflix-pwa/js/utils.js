import { SEED_WORDLIST } from "./constants.js";

export const $ = id => document.getElementById(id);
export const pad2 = num => String(num).padStart(2, "0");
export const formatXno = amount => `${Number(amount).toFixed(4)} Ӿ`;

export function shortenNano(addr) {
  return `${addr.slice(0, 11)}...${addr.slice(-7)}`;
}

function getRandomBytes(length) {
  const bytes = new Uint8Array(length);
  if (window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    console.warn("[NANFLIX CRYPTO] Web Crypto API no disponible; usando respaldo Math.random().");
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return bytes;
}

export function randomHex(length) {
  const bytes = getRandomBytes(Math.ceil(length / 2));
  return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("").slice(0, length).toUpperCase();
}

export function randomNanoAddress() {
  const alphabet = "13456789abcdefghijkmnopqrstuwxyz";
  const bytes = getRandomBytes(52);
  const body = Array.from(bytes, b => alphabet[b % alphabet.length]).join("");
  const address = `nano_3${body}`;
  console.debug(`[NANFLIX CRYPTO] Nueva dirección Nano generada: ${shortenNano(address)}`);
  return address;
}

export function randomSeedPhrase() {
  const bytes = getRandomBytes(24);
  console.debug(`[NANFLIX CRYPTO] Frase semilla de ${bytes.length} palabras generada (oculta en consola).`);
  return Array.from(bytes, b => SEED_WORDLIST[b % SEED_WORDLIST.length]).join(" ");
}

export function copyToClipboard(text) {
  if (navigator.clipboard?.writeText) {
    console.debug(`[NANFLIX UTILS] Texto copiado al portapapeles (${text.length} caracteres).`);
    return navigator.clipboard.writeText(text);
  }

  console.debug("[NANFLIX UTILS] Usando respaldo execCommand('copy') para portapapeles.");
  const helper = document.createElement("textarea");
  helper.value = text;
  document.body.appendChild(helper);
  helper.select();
  document.execCommand("copy");
  helper.remove();
  return Promise.resolve();
}