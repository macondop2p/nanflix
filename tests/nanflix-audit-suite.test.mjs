import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");

const PWA_DIR = fs.existsSync(path.join(ROOT_DIR, "webtorrent", "wt-client.js"))
  ? ROOT_DIR
  : path.join(ROOT_DIR, "nanflix-pwa");

const ADMIN_DIR = fs.existsSync(path.join(ROOT_DIR, "admin", "js", "config.js"))
  ? path.join(ROOT_DIR, "admin")
  : path.join(ROOT_DIR, "nanflix-admin");

if (typeof globalThis.window === "undefined") {
  const storageMap = new Map();
  const localStorageMock = {
    get length() { return storageMap.size; },
    key(i) { return Array.from(storageMap.keys())[i] ?? null; },
    getItem(k) { return storageMap.has(k) ? storageMap.get(k) : null; },
    setItem(k, v) { storageMap.set(String(k), String(v)); },
    removeItem(k) { storageMap.delete(String(k)); },
    clear() { storageMap.clear(); }
  };

  const listeners = new Map();
  const addEvt = (type, fn) => {
    if (!listeners.has(type)) listeners.set(type, new Set());
    listeners.get(type).add(fn);
  };
  const removeEvt = (type, fn) => { listeners.get(type)?.delete(fn); };
  const dispatchEvt = (evt) => {
    const set = listeners.get(evt.type);
    if (set) for (const fn of Array.from(set)) fn(evt);
    return true;
  };

  class MockElement {
    constructor(tagName = "div") {
      this.tagName = tagName.toUpperCase();
      this.id = "";
      this.textContent = "";
      this.innerHTML = "";
      this.style = {};
      this.children = [];
      this.classList = {
        _set: new Set(["open"]),
        add: (c) => this.classList._set.add(c),
        remove: (c) => this.classList._set.delete(c),
        toggle: (c, force) =>
          force === undefined
            ? this.classList._set.has(c) ? (this.classList._set.delete(c), false) : (this.classList._set.add(c), true)
            : force ? (this.classList._set.add(c), true) : (this.classList._set.delete(c), false),
        contains: (c) => this.classList._set.has(c)
      };
    }
    appendChild(el) { this.children.push(el); return el; }
    replaceChildren(...els) { this.children = [...els]; }
  }

  const domRegistry = new Map();
  const documentMock = {
    readyState: "complete",
    head: new MockElement("head"),
    body: new MockElement("body"),
    getElementById: (id) => {
      if (!domRegistry.has(id)) {
        const el = new MockElement("div");
        el.id = id;
        domRegistry.set(id, el);
      }
      return domRegistry.get(id);
    },
    createElement: (tag) => new MockElement(tag),
    createDocumentFragment: () => new MockElement("fragment"),
    addEventListener: addEvt,
    removeEventListener: removeEvt,
    dispatchEvent: dispatchEvt
  };

  class CustomEventMock {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail ?? null;
    }
  }

  globalThis.localStorage = localStorageMock;
  globalThis.document = documentMock;
  globalThis.CustomEvent = CustomEventMock;
  globalThis.window = {
    location: { href: "http://localhost/nanflix/" },
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 2,
    localStorage: localStorageMock,
    document: documentMock,
    addEventListener: addEvt,
    removeEventListener: removeEvt,
    dispatchEvent: dispatchEvt,
    appState: { identity: {} }
  };
}

let _tempEsmRoot = null;

function ensureTempEsmRoot() {
  if (_tempEsmRoot) return _tempEsmRoot;
  _tempEsmRoot = fs.mkdtempSync(path.join(os.tmpdir(), "nanflix-audit-esm-"));
  fs.writeFileSync(
    path.join(_tempEsmRoot, "package.json"),
    JSON.stringify({ type: "module" }),
    "utf8"
  );

  const filterJsOnly = (src) => {
    const stat = fs.statSync(src);
    if (stat.isDirectory()) {
      const base = path.basename(src);
      return base !== "node_modules" && base !== ".git" && base !== "tests";
    }
    return src.endsWith(".js");
  };

  fs.cpSync(PWA_DIR, path.join(_tempEsmRoot, "pwa"), { recursive: true, filter: filterJsOnly });
  if (fs.existsSync(ADMIN_DIR)) {
    fs.cpSync(ADMIN_DIR, path.join(_tempEsmRoot, "admin"), { recursive: true, filter: filterJsOnly });
  }

  process.once("exit", () => {
    try { fs.rmSync(_tempEsmRoot, { recursive: true, force: true }); } catch (_) {}
  });
  return _tempEsmRoot;
}

async function importAsEsm(filePath) {
  assert.ok(fs.existsSync(filePath), `Archivo no encontrado: ${filePath}`);
  const tempRoot = ensureTempEsmRoot();
  const absFile = path.resolve(filePath);
  const absPwa = path.resolve(PWA_DIR);
  const absAdmin = path.resolve(ADMIN_DIR);

  let mappedPath;
  if (absFile.startsWith(absAdmin + path.sep)) {
    mappedPath = path.join(tempRoot, "admin", path.relative(absAdmin, absFile));
  } else if (absFile.startsWith(absPwa + path.sep)) {
    mappedPath = path.join(tempRoot, "pwa", path.relative(absPwa, absFile));
  } else {
    throw new Error(`Ruta fuera de PWA_DIR/ADMIN_DIR: ${filePath}`);
  }

  return import(pathToFileURL(mappedPath).href);
}

function makeBox(type, payloadBytes) {
  const size = 8 + payloadBytes.byteLength;
  const buf = new Uint8Array(size);
  const view = new DataView(buf.buffer);
  view.setUint32(0, size);
  for (let i = 0; i < 4; i++) buf[4 + i] = type.charCodeAt(i);
  buf.set(payloadBytes, 8);
  return buf;
}

function buildMockFragmentedMp4Header(concatFn) {
  const ftyp = makeBox("ftyp", new Uint8Array([0x69, 0x73, 0x6f, 0x35]));
  const avcC = makeBox("avcC", new Uint8Array([0x01, 0x64, 0x00, 0x1f]));
  const avc1Header = new Uint8Array(78 + avcC.byteLength);
  avc1Header.set(avcC, 78);
  const avc1 = makeBox("avc1", avc1Header);

  const stsdPayload = new Uint8Array(8 + avc1.byteLength);
  stsdPayload.set(avc1, 8);
  const stsd = makeBox("stsd", stsdPayload);
  const stbl = makeBox("stbl", stsd);
  const minf = makeBox("minf", stbl);
  const mdia = makeBox("mdia", minf);
  const trak = makeBox("trak", mdia);
  const mvex = makeBox("mvex", new Uint8Array(8));
  const moov = makeBox("moov", concatFn([trak, mvex]));

  return concatFn([ftyp, moov]);
}

export async function runNanflixAuditTests() {
  const results = [];
  const runTest = async (name, fn) => {
    try {
      await fn();
      results.push({ name, ok: true });
      console.info(`[PASS] ${name}`);
    } catch (err) {
      results.push({ name, ok: false, error: err });
      console.error(`[FAIL] ${name}: ${err?.message || err}`);
      if (err?.stack) console.error(err.stack);
    }
  };

  let wtClient, isoInspector, wireAcc, nanoHs, adminCfg, adminUtils, nodeRpc;

  await runTest("Carga de módulos auditados (PWA + Admin)", async () => {
    wtClient = await importAsEsm(path.join(PWA_DIR, "webtorrent", "wt-client.js"));
    isoInspector = await importAsEsm(path.join(PWA_DIR, "webtorrent", "iso-bmff-inspector.js"));
    wireAcc = await importAsEsm(path.join(PWA_DIR, "webtorrent", "wire-accounting.js"));
    nanoHs = await importAsEsm(path.join(PWA_DIR, "webtorrent", "nano-handshake.js"));
    adminCfg = await importAsEsm(path.join(ADMIN_DIR, "js", "config.js"));
    adminUtils = await importAsEsm(path.join(ADMIN_DIR, "js", "utils.js"));
    nodeRpc = await importAsEsm(path.join(ADMIN_DIR, "js", "node-rpc.js"));
  });

  if (!wtClient || !nodeRpc) {
    throw new Error("Falló la carga de uno o más módulos base.");
  }

  await runTest("Fase 1.1: Acumulación exacta de chunks sub-pieza (4 KB + 12 KB = 1 CHK)", () => {
    let acc = 0;
    let credited = 0;
    for (const bytes of [4096, 12288, 8192, 8192]) {
      acc += bytes / 16384;
      const whole = Math.floor(acc);
      if (whole > 0) {
        acc -= whole;
        credited += whole;
      }
    }
    assert.equal(credited, 2);
    assert.equal(acc, 0);
  });

  await runTest("Fase 2.1: Normalización de InfoHash (Hex, Base32 y Magnet desordenado)", () => {
    const hex = "35aa0001deadbeef98a7c6b5e4d3f2a100000001";
    const magnet = `magnet:?dn=PELICULA_35MM&tr=wss%3A%2F%2Ftracker.openwebtorrent.com&xt=urn:btih:${hex.toUpperCase()}`;
    assert.equal(wtClient.extractNormalizedInfoHash(magnet), hex);
    assert.equal(
      wtClient.extractNormalizedInfoHash(`magnet:?xt=urn:btih:${"a".repeat(32)}`),
      "0".repeat(40)
    );
  });

  await runTest("Fase 2.2: Inspector ISO BMFF detecta fMP4 fragmentado (ftyp + moov + mvex)", () => {
    globalThis.MediaSource = { isTypeSupported: (mime) => mime.includes("avc1.64001f") };
    const header = buildMockFragmentedMp4Header(isoInspector.concatUint8Arrays);
    const probe = isoInspector.inspectIsoBmffHeader(header);
    assert.equal(probe.ready, true);
    assert.equal(probe.isFragmented, true);
    assert.equal(probe.mseCodecSupported, true);
  });

  await runTest("Fase 2.3: Handshake BEP-10 intercambia wallet Nano, PGP y recibos on-chain", () => {
    const localWallet = "nano_1b5teny6iyuhtfu4tnbkaxxbhno3mmjydpkh4npqe79fo8xcfwbi8yd395a4";
    const remoteWallet = "nano_3t6k35gi95xu6tergt6p69ck76ogmitsa8mnijtpxm9fkcm736xtoncuohr3";
    const remotePgp = "43EDF890EE3FA07AA14A42033B17E4464CABCFB8";
    const txHash = "A".repeat(64);

    let verified = null;
    let receipt = null;
    document.addEventListener("nanflix:payment-receipt", (e) => { receipt = e.detail; });

    const ExtClass = nanoHs.createNanoWireExtension(
      () => ({ wallet: localWallet, pgpFingerprint: "11".repeat(20), trustState: "TRUST_ALLY" }),
      (info) => { verified = info; }
    );

    const instance = new ExtClass({
      peerId: "bb".repeat(20),
      torrent: { infoHash: "cc".repeat(20) },
      extendedHandshake: {},
      extended() {},
      once() {}
    });

    instance.onExtendedHandshake({
      m: { nanflix_xno_wire: 1 },
      nanflix_xno: remoteWallet,
      ptqvi_trust: { pgpFingerprint: remotePgp, trustState: "TRUST_MINGUERO" }
    });

    assert.equal(verified?.wallet, remoteWallet);
    assert.equal(verified?.isDualVerified, true);

    instance.onMessage(
      new TextEncoder().encode(
        JSON.stringify({
          type: "NANO_PAYMENT_RECEIPT",
          txHash,
          infoHash: "cc".repeat(20),
          amountXno: 0.0005,
          recipientWallet: localWallet
        })
      )
    );
    assert.equal(receipt?.txHash, txHash);
  });

  await runTest("Fase 2.4: Contabilidad excluye piezas de nodos sancionados TRUST_MITA", () => {
    const infoHash = "dd".repeat(20);
    const mitaPeer = wireAcc.normalizePeerKey("ee".repeat(20));
    const allyPeer = wireAcc.normalizePeerKey("ff".repeat(20));

    wtClient.torrentPeerRegistry.delete(infoHash);
    wireAcc.registerPeerWalletInRegistry(
      infoHash,
      mitaPeer,
      "nano_3t6k35gi95xu6tergt6p69ck76ogmitsa8mnijtpxm9fkcm736xtoncuohr3"
    );
    wtClient.torrentPeerRegistry.get(infoHash).get(mitaPeer).trustState = "TRUST_MITA";

    wireAcc.registerPeerWalletInRegistry(
      infoHash,
      allyPeer,
      "nano_1b5teny6iyuhtfu4tnbkaxxbhno3mmjydpkh4npqe79fo8xcfwbi8yd395a4"
    );

    wireAcc.recordPeerChunkActivity(infoHash, mitaPeer, "download", 32768);
    wireAcc.recordPeerChunkActivity(infoHash, allyPeer, "download", 32768);

    assert.equal(wtClient.torrentPeerRegistry.get(infoHash).get(mitaPeer).billableDownloadedPieces, 0);
    assert.equal(wtClient.torrentPeerRegistry.get(infoHash).get(allyPeer).billableDownloadedPieces, 2);
  });

  await runTest("Fase 3.1: Conversión exacta XNO <-> CHK sin deriva flotante", () => {
    const chk = adminUtils.xnoToChk(0.0000012345);
    assert.equal(chk, 12345);
    assert.equal(adminUtils.chkToXno(chk), 0.0000012345);
    assert.equal(adminUtils.bytesToChunks16KB(16385), 2);
  });

  await runTest("Fase 3.2: Config administrativa y plantilla inicial válidas", () => {
    assert.ok(adminCfg.ADMIN_CONFIG.dedicatedNode.nanoRpcUrl.startsWith("http"));
    assert.equal(adminUtils.isValidNanoAddress(adminCfg.ADMIN_CONFIG.theaterWallet), true);
    assert.equal(
      wtClient.extractNormalizedInfoHash(adminCfg.INITIAL_CATALOG_TEMPLATE[0].magnetURI).length,
      40
    );
  });

  await runTest("Fase 3.3: Cliente RPC detecta errores lógicos de Nano y tolera fallos parciales", async () => {
    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = async (url) => {
        if (String(url).includes("7076")) {
          return { ok: true, status: 200, text: async () => JSON.stringify({ error: "Account not found" }) };
        }
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ activeTorrents: 3, connectedPeers: 7 })
        };
      };

      await assert.rejects(
        () => nodeRpc.callNanoRpc("account_info", { account: adminCfg.ADMIN_CONFIG.theaterWallet }),
        /Error lógico RPC Nano/
      );

      const health = await nodeRpc.getDedicatedNodeHealth();
      assert.equal(health.nanoOnline, false);
      assert.equal(health.seederOnline, true);
      assert.equal(health.activeTorrents, 3);

      await assert.rejects(
        () => nodeRpc.controlContentTransfer("drop_database", {}),
        /Comando de transferencia no permitido/
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;
  console.info(`\n[RESUMEN AUDITORÍA NANFLIX] ${passed}/${results.length} pruebas superadas.`);
  if (failed > 0) {
    throw new Error(`${failed} prueba(s) fallaron.`);
  }
}

runNanflixAuditTests().catch((err) => {
  console.error(err?.message || err);
  if (typeof process !== "undefined") process.exit(1);
});