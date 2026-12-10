"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { WebSocketServer } = require("ws");

const PORT = Number(process.env.PORT) || 3000;
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, "data.json");
const MAX_DOCS = 20000;
const MAX_DOC_BYTES = 256 * 1024;
const MAX_MESSAGE_BYTES = 512 * 1024;

let store = {};
try {
  store = JSON.parse(fs.readFileSync(DATA_FILE, "utf8")) || {};
} catch (error) {
  if (error.code !== "ENOENT") console.warn("No se pudo leer data.json:", error.message);
}

let dirty = false;
let writeInProgress = false;

function persistStore() {
  if (!dirty || writeInProgress) return;
  writeInProgress = true;
  const tmp = DATA_FILE + ".tmp";
  fs.writeFile(tmp, JSON.stringify(store), (error) => {
    if (error) {
      writeInProgress = false;
      dirty = true;
      console.warn("No se pudo guardar data.json:", error.message);
      return;
    }
    fs.rename(tmp, DATA_FILE, (renameError) => {
      writeInProgress = false;
      if (renameError) {
        dirty = true;
        console.warn("No se pudo reemplazar data.json:", renameError.message);
      }
    });
  });
}

const saveTimer = setInterval(persistStore, 3000);
saveTimer.unref();

const SEGMENT = /^[A-Za-z0-9_.~:@+-]{1,200}$/;
function validRoomPath(value) {
  if (typeof value !== "string" || value.length > 1000) return false;
  const parts = value.split("/");
  return parts.length === 6 &&
    parts.every((part) => SEGMENT.test(part) && part !== "." && part !== "..") &&
    parts[0] === "artifacts" &&
    parts[1] === "monopoly-espana-deluxe" &&
    parts[2] === "public" &&
    parts[3] === "data" &&
    parts[4] === "monopoly_rooms" &&
    /^[A-Z0-9]{4,8}$/.test(parts[5]);
}

const isPlainObject = (value) => value && typeof value === "object" && !Array.isArray(value);
function deepMerge(target, source) {
  const result = Object.assign({}, target);
  for (const [key, value] of Object.entries(source)) {
    result[key] = isPlainObject(value) && isPlainObject(result[key])
      ? deepMerge(result[key], value)
      : value;
  }
  return result;
}

function getSnapshot(roomPath) {
  return {
    id: roomPath.split("/").pop(),
    exists: Object.prototype.hasOwnProperty.call(store, roomPath),
    data: store[roomPath]
  };
}

const clients = new Set();
function send(ws, message) {
  if (ws.readyState === 1) ws.send(JSON.stringify(message));
}

function notifyRoom(roomPath) {
  for (const ws of clients) {
    for (const [subscriptionId, subscription] of ws.subscriptions) {
      if (subscription.path === roomPath) {
        send(ws, { t: "snap", sid: subscriptionId, doc: getSnapshot(roomPath) });
      }
    }
  }
}

function handleMessage(ws, message) {
  if (!message || typeof message !== "object") return;

  // Keepalive for long-running browser sessions.
  if (message.t === "ping") return send(ws, { t: "pong" });
  if (message.t === "hello") {
    ws.uid = typeof message.uid === "string" && /^u_[a-z0-9]{6,40}$/.test(message.uid)
      ? message.uid
      : crypto.randomUUID();
    return send(ws, { t: "welcome", peer: ws.peer });
  }
  if (message.t === "unsub") {
    ws.subscriptions.delete(String(message.sid));
    return;
  }

  const reply = (data) => send(ws, { t: "res", id: message.id, ok: true, data });
  const fail = (code, text) => send(ws, { t: "res", id: message.id, ok: false, code, message: text });

  if (["get", "set", "update", "sub"].includes(message.t) && !validRoomPath(message.path)) {
    return fail("invalid_argument", "Ruta de sala no válida");
  }

  if (message.t === "get") return reply(getSnapshot(message.path));

  if (message.t === "set" || message.t === "update") {
    if (!isPlainObject(message.data)) return fail("invalid_argument", "Datos no válidos");
    if (message.t === "update" && !Object.prototype.hasOwnProperty.call(store, message.path)) {
      return fail("not_found", "La sala no existe");
    }
    if (!Object.prototype.hasOwnProperty.call(store, message.path) && Object.keys(store).length >= MAX_DOCS) {
      return fail("quota_exceeded", "Servidor lleno");
    }

    const next = message.t === "set" ? message.data : deepMerge(store[message.path], message.data);
    if (Buffer.byteLength(JSON.stringify(next)) > MAX_DOC_BYTES) {
      return fail("too_large", "Estado de partida demasiado grande");
    }

    store[message.path] = next;
    dirty = true;
    reply({ saved: true });
    notifyRoom(message.path);
    return;
  }

  if (message.t === "sub") {
    ws.subscriptions.set(String(message.sid), { path: message.path });
    return send(ws, { t: "snap", sid: String(message.sid), doc: getSnapshot(message.path) });
  }

  if (message.id !== undefined) fail("unsupported_operation", "Operación no reconocida");
}

function getIndexFile() {
  const candidates = [
    path.join(__dirname, "index.html"),
    path.join(__dirname, "public", "index.html")
  ];
  return candidates.find((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile());
}

const server = http.createServer((request, response) => {
  const pathname = new URL(request.url, "http://localhost").pathname;

  if (pathname === "/healthz") {
    const indexFile = getIndexFile();
    response.writeHead(indexFile ? 200 : 503, { "Content-Type": "application/json; charset=utf-8" });
    return response.end(JSON.stringify({
      ok: Boolean(indexFile),
      websocket: "/ws",
      page: indexFile ? path.relative(__dirname, indexFile).replace(/\\/g, "/") : null
    }));
  }

  if (pathname !== "/" && pathname !== "/index.html") {
    response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    return response.end("Not found");
  }

  const indexFile = getIndexFile();
  if (!indexFile) {
    response.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
    return response.end("No se encuentra index.html ni public/index.html");
  }

  fs.readFile(indexFile, (error, body) => {
    if (error) {
      response.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      return response.end("No se pudo leer el archivo del juego");
    }
    response.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store, no-cache, must-revalidate"
    });
    response.end(body);
  });
});

const webSocketServer = new WebSocketServer({ server, path: "/ws", maxPayload: MAX_MESSAGE_BYTES });
webSocketServer.on("connection", (ws) => {
  ws.peer = crypto.randomBytes(8).toString("hex");
  ws.subscriptions = new Map();
  clients.add(ws);

  ws.on("message", (raw) => {
    let message;
    try {
      message = JSON.parse(raw.toString());
    } catch {
      return send(ws, { t: "error", message: "Mensaje JSON no válido" });
    }
    try {
      handleMessage(ws, message);
    } catch (error) {
      console.error("Error procesando mensaje WebSocket:", error);
      send(ws, { t: "res", id: message && message.id, ok: false, code: "internal_error", message: "Error interno del servidor" });
    }
  });

  ws.on("close", () => clients.delete(ws));
  ws.on("error", (error) => console.warn("WebSocket:", error.message));
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Monopoly online escuchando en el puerto ${PORT}`);
  console.log(`Página del juego: ${getIndexFile() || "NO ENCONTRADA"}`);
});

function shutdown() {
  clearInterval(saveTimer);
  if (dirty) {
    try {
      fs.writeFileSync(DATA_FILE, JSON.stringify(store));
    } catch (error) {
      console.warn("No se pudo guardar al cerrar:", error.message);
    }
  }
  webSocketServer.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
