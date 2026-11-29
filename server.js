require("dotenv").config();

const express = require("express");
const path = require("path");
const fs = require("fs");
const pino = require("pino");
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion
} = require("@whiskeysockets/baileys");

const app = express();
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

const PORT = Number(process.env.PORT || 3000);
const OWNER = String(process.env.BOT_OWNER || "").replace(/\D/g, "");
const PREFIX = process.env.BOT_PREFIX || ".";
const PASSWORD = process.env.DASHBOARD_PASSWORD || "";

const DATA_FILE = path.join(__dirname, "data.json");
const AUTH_DIR = path.join(__dirname, "auth_info");
let db = { users: {}, groups: {}, settings: { botName: "ASHER BOT", prefix: PREFIX } };
if (fs.existsSync(DATA_FILE)) {
  try { db = { ...db, ...JSON.parse(fs.readFileSync(DATA_FILE, "utf8")) }; }
  catch { console.error("No se pudo leer data.json; se inicia una base nueva."); }
}
function saveDb() {
  fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2));
}
let sock = null;
let connectionStatus = "disconnected";
let pairingBusy = false;

function auth(req, res, next) {
  if (!PASSWORD) return next();
  const supplied = req.headers["x-dashboard-password"] || req.query.password;
  if (supplied !== PASSWORD) return res.status(401).json({ error: "Contraseña del panel incorrecta." });
  next();
}
app.use("/api", auth);

app.get("/api/status", (req, res) => res.json({
  status: connectionStatus,
  connected: connectionStatus === "connected",
  botName: db.settings.botName,
  prefix: db.settings.prefix
}));

app.post("/api/pair", async (req, res) => {
  const phone = String(req.body.phone || "").replace(/\D/g, "");
  if (phone.length < 8 || phone.length > 15) {
    return res.status(400).json({ error: "Ingresá el número con código de país, solo dígitos." });
  }
  if (sock?.user) return res.status(409).json({ error: "WhatsApp ya está conectado." });
  if (pairingBusy) return res.status(409).json({ error: "Ya hay una solicitud de vinculación en curso." });

  pairingBusy = true;
  try {
    await startSocket();
    // Pairing code can only be requested after the socket has initialized.
    const code = await sock.requestPairingCode(phone);
    res.json({ code: code.match(/.{1,4}/g)?.join("-") || code });
  } catch (err) {
    console.error("Pairing error:", err);
    res.status(500).json({ error: "No se pudo generar el código. Revisá el número y los registros del servidor." });
  } finally {
    pairingBusy = false;
  }
});

app.post("/api/settings", (req, res) => {
  const botName = String(req.body.botName || "ASHER BOT").slice(0, 32);
  const prefix = String(req.body.prefix || ".").slice(0, 3);
  db.settings = { ...db.settings, botName, prefix };
  saveDb();
  res.json({ ok: true, settings: db.settings });
});

app.get("/api/commands", (req, res) => res.json({
  commands: [
    ["menu","General"],["daily","Economía"],["balance","Economía"],
    ["registrar","Perfil"],["profile","Perfil"],["modadmin","Grupos"],
    ["ai","IA (requiere proveedor)"],["s","Stickers (pendiente)"],
    ["play","Descargas (pendiente)"],["antilink","Protección (pendiente)"]
  ]
}));

async function startSocket() {
  if (sock) return;
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  let version;
  try { ({ version } = await fetchLatestBaileysVersion()); } catch {}
  sock = makeWASocket({
    ...(version ? { version } : {}),
    auth: state,
    logger: pino({ level: "silent" }),
    printQRInTerminal: false,
    browser: ["ASHER BOT", "Chrome", "1.0.0"]
  });

  sock.ev.on("creds.update", saveCreds);
  sock.ev.on("connection.update", ({ connection, lastDisconnect }) => {
    if (connection) connectionStatus = connection;
    if (connection === "close") {
      const code = lastDisconnect?.error?.output?.statusCode;
      sock = null;
      connectionStatus = "disconnected";
      if (code !== DisconnectReason.loggedOut) {
        setTimeout(() => startSocket().catch(console.error), 4000);
      }
    }
    if (connection === "open") connectionStatus = "connected";
  });
  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    if (type !== "notify") return;
    for (const message of messages) {
      try { await handleMessage(message); }
      catch (e) { console.error("Command error:", e); }
    }
  });
}

function getText(m) {
  const msg = m.message || {};
  return msg.conversation ||
    msg.extendedTextMessage?.text ||
    msg.imageMessage?.caption ||
    msg.videoMessage?.caption ||
    msg.documentMessage?.caption || "";
}
function userId(jid) { return String(jid || "").split("@")[0]; }
function isGroup(jid) { return String(jid || "").endsWith("@g.us"); }
function getUser(jid) {
  const id = userId(jid);
  db.users[id] ||= { registered: false, coins: 0, bank: 0, streak: 0, lastDaily: null };
  return db.users[id];
}
async function isGroupAdmin(chat, sender) {
  try {
    const metadata = await sock.groupMetadata(chat);
    const participant = metadata.participants.find(p => p.id === sender);
    return Boolean(participant?.admin);
  } catch { return false; }
}
async function reply(chat, text, quoted) {
  return sock.sendMessage(chat, { text }, quoted ? { quoted } : {});
}

async function handleMessage(m) {
  if (!m.message || m.key.fromMe) return;
  const chat = m.key.remoteJid;
  const sender = m.key.participant || m.key.remoteJid;
  const text = getText(m).trim();
  const prefix = db.settings.prefix || PREFIX;
  // Accept slash commands for /modadmin, and the configured dot prefix for others.
  if (!(text.startsWith(prefix) || text.startsWith("/"))) return;
  const parts = text.slice(1).trim().split(/\s+/);
  const command = (parts.shift() || "").toLowerCase();
  const args = parts;
  const group = isGroup(chat);
  const senderNumber = userId(sender);
  const owner = OWNER && senderNumber === OWNER;
  const groupAdmin = group ? await isGroupAdmin(chat, sender) : false;

  if (group) {
    db.groups[chat] ||= { modadmin: false };
    if (command === "modadmin") {
      if (!owner && !groupAdmin) return reply(chat, "⛔ Solo el propietario o un administrador puede cambiar este modo.", m);
      const mode = (args[0] || "").toLowerCase();
      if (!["on", "off"].includes(mode)) return reply(chat, "Uso: /modadmin on o /modadmin off", m);
      db.groups[chat].modadmin = mode === "on";
      saveDb();
      return reply(chat, mode === "on" ? "🔒 Modo administrador activado. Solo admins pueden usar comandos." : "🔓 Modo administrador desactivado. Todos pueden usar comandos.", m);
    }
    if (db.groups[chat].modadmin && !owner && !groupAdmin) return;
  }

  const user = getUser(sender);
  switch (command) {
    case "menu":
    case "help":
      return reply(chat,
        `🤖 ${db.settings.botName}\n\n` +
        `${prefix}registrar - Crear tu perfil\n${prefix}profile - Ver tu perfil\n` +
        `${prefix}daily - Recompensa diaria\n${prefix}balance - Consultar saldo\n` +
        `/modadmin on|off - Permisos del grupo\n\n` +
        "Otros módulos (IA, stickers, descargas y protección avanzada) se conectarán en siguientes etapas.", m);
    case "registrar":
      user.registered = true;
      user.registeredAt ||= new Date().toISOString();
      saveDb();
      return reply(chat, "✅ Tu perfil básico de ASHER BOT quedó registrado. Podrás ampliarlo cuando se conecte el módulo de perfiles.", m);
    case "profile":
    case "perfil":
      return reply(chat,
        `👤 PERFIL ASHER\nUsuario: @${senderNumber}\nRegistro: ${user.registered ? "Sí" : "No"}\nMonedero: ₳${user.coins}\nBanco: ₳${user.bank}\nRacha diaria: ${user.streak} días`,
        m);
    case "balance":
    case "bal":
      return reply(chat, `💰 Tu saldo:\nCartera: ₳${user.coins}\nBanco: ₳${user.bank}\nTotal: ₳${user.coins + user.bank}`, m);
    case "daily": {
      const today = new Date().toISOString().slice(0, 10);
      if (user.lastDaily === today) return reply(chat, "🎁 Ya reclamaste tu recompensa de hoy. Volvé mañana.", m);
      const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
      user.streak = user.lastDaily === yesterday ? Math.min(30, user.streak + 1) : 1;
      const reward = 1000 + 500 * (user.streak - 1);
      user.coins += reward;
      user.lastDaily = today;
      saveDb();
      return reply(chat, `🎁 DAILY REWARD\n+₳${reward.toLocaleString("en-US")}\n🔥 Racha: ${user.streak} día(s)\n💰 Saldo: ₳${user.coins.toLocaleString("en-US")}`, m);
    }
    default:
      return;
  }
}

app.listen(PORT, () => {
  console.log(`ASHER BOT Maker running at http://localhost:${PORT}`);
  if (!PASSWORD) console.warn("AVISO: configurá DASHBOARD_PASSWORD antes de exponer el panel a internet.");
});
