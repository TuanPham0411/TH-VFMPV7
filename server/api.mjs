import { askVoiceChat, voiceChatEnabled } from "./voice-chat.mjs";
import { createServer } from "node:http";
import { createHash, randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { OAuth2Client } from "google-auth-library";
import { createChargingLookup, createRoadLookup, lookupChargingRoute } from "./roads.mjs";

const clientId = process.env.GOOGLE_CLIENT_ID || "";
const youtubeKey = process.env.YOUTUBE_API_KEY || "";
const origin = process.env.APP_ORIGIN || "https://mpv7.th.io.vn";
const google = new OAuth2Client(clientId);
const db = new DatabaseSync(process.env.DB_PATH || "/data/gps.sqlite");
const sessionAge = 60 * 60 * 24 * 14;
const cookieName = "__Host-mpv7_session";

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS users (
    subject TEXT PRIMARY KEY, name TEXT NOT NULL, created INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    hash TEXT PRIMARY KEY, subject TEXT NOT NULL, name TEXT NOT NULL, expires INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS playlist (
    id INTEGER PRIMARY KEY,
    subject TEXT NOT NULL,
    kind TEXT NOT NULL,
    youtube_id TEXT NOT NULL,
    title TEXT NOT NULL,
    UNIQUE (subject, kind, youtube_id)
  );
`);

db.exec(`
  CREATE TABLE IF NOT EXISTS playlists (
    id INTEGER PRIMARY KEY, subject TEXT NOT NULL, name TEXT NOT NULL,
    UNIQUE(subject, name)
  );
  CREATE TABLE IF NOT EXISTS tracks (
    id INTEGER PRIMARY KEY, playlist_id INTEGER NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
    kind TEXT NOT NULL, youtube_id TEXT NOT NULL, title TEXT NOT NULL,
    UNIQUE(playlist_id, kind, youtube_id)
  );
`);
if (db.prepare("PRAGMA user_version").get().user_version === 0) {
  db.exec(`
    BEGIN;
    INSERT OR IGNORE INTO playlists (subject, name) SELECT DISTINCT subject, 'Yêu thích' FROM playlist;
    INSERT OR IGNORE INTO tracks (playlist_id, kind, youtube_id, title)
      SELECT playlists.id, playlist.kind, playlist.youtube_id, playlist.title
      FROM playlist JOIN playlists ON playlists.subject = playlist.subject AND playlists.name = 'Yêu thích';
    PRAGMA user_version = 1;
    COMMIT;
  `);
}

const lookupRoads = createRoadLookup(db);
const lookupCharging = createChargingLookup(db);

const hash = (token) => createHash("sha256").update(token).digest("hex");
const now = () => Math.floor(Date.now() / 1000);
const cookie = (token, age) => `${cookieName}=${token}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${age}`;

function sessionToken(request) {
  return (request.headers.cookie || "").split(";").map((part) => part.trim())
    .find((part) => part.startsWith(cookieName + "="))?.slice(cookieName.length + 1);
}

function reply(response, code, data) {
  response.writeHead(code, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  response.end(JSON.stringify(data));
}

async function json(request) {
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 16384) throw new Error("Request body too large");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString());
}

async function handle(request, response) {
  const { method } = request;
  const path = new URL(request.url, origin);
  const url = path.pathname;
  if (method !== "GET" && request.headers.origin !== origin) {
    return reply(response, 403, { error: "Yêu cầu không hợp lệ." });
  }

  if (method === "GET" && url === "/api/charging-route") {
    const result = await lookupChargingRoute(path.searchParams);
    return reply(response, result.status, result.payload);
  }

  if (method === "GET" && (url === "/api/roads" || url === "/api/charging")) {
    const lookup = url === "/api/roads" ? lookupRoads : lookupCharging;
    const result = await lookup(path.searchParams.get("lat"), path.searchParams.get("lon"));
    return reply(response, result.status, result.payload);
  }

  const token = sessionToken(request);
  const session = token && db.prepare("SELECT subject, name FROM sessions WHERE hash = ? AND expires > ?")
    .get(hash(token), now());

  if (method === "GET" && url === "/api/session") {
    return reply(response, 200, { clientId, youtubeSearch: Boolean(youtubeKey), voiceChat: voiceChatEnabled, user: session ? { name: session.name } : null });
  }
  if (method === "POST" && url === "/api/login") {
    if (!clientId) return reply(response, 503, { error: "Chưa cấu hình đăng nhập Google." });
    const body = await json(request);
    if (typeof body?.credential !== "string") return reply(response, 400, { error: "Thiếu thông tin đăng nhập." });
    let user;
    try {
      user = (await google.verifyIdToken({ idToken: body.credential, audience: clientId })).getPayload();
    } catch {
      return reply(response, 401, { error: "Không xác thực được tài khoản Google." });
    }
    if (!user?.sub) return reply(response, 401, { error: "Tài khoản Google không hợp lệ." });
    const displayName = user.name || "Google";
    db.prepare(`
      INSERT INTO users (subject, name, created) VALUES (?, ?, ?)
      ON CONFLICT (subject) DO UPDATE SET name = excluded.name
    `).run(user.sub, displayName, now());
    const newToken = randomBytes(32).toString("base64url");
    db.prepare("DELETE FROM sessions WHERE expires <= ?").run(now());
    if (token) db.prepare("DELETE FROM sessions WHERE hash = ?").run(hash(token));
    db.prepare("INSERT INTO sessions VALUES (?, ?, ?, ?)").run(hash(newToken), user.sub, displayName, now() + sessionAge);
    response.setHeader("Set-Cookie", cookie(newToken, sessionAge));
    return reply(response, 200, { user: { name: displayName } });
  }
  if (method === "POST" && url === "/api/logout") {
    if (token) db.prepare("DELETE FROM sessions WHERE hash = ?").run(hash(token));
    response.setHeader("Set-Cookie", cookie("", 0));
    return reply(response, 200, {});
  }
  if (method === "POST" && url === "/api/voice-chat") {
    if (!session) return reply(response, 401, { error: "Hãy đăng nhập Google để dùng ChatGPT." });
    const result = await askVoiceChat(session.subject, await json(request));
    return reply(response, result.status, result.payload);
  }
  if (!session) return reply(response, 401, { error: "Hãy đăng nhập để dùng playlist." });


  const subject = session.subject;
  if (method === "GET" && url === "/api/youtube") {
    return searchYouTube(response, subject, path.searchParams.get("q")?.trim());
  }
  if (url === "/api/playlists") {
    if (method === "GET") {
      return reply(response, 200, { playlists: db.prepare(
        "SELECT id, name FROM playlists WHERE subject = ? ORDER BY id"
      ).all(subject) });
    }
    if (method === "POST") {
      const name = playlistName(await json(request));
      if (!name) return reply(response, 400, { error: "Tên playlist cần từ 1 đến 60 ký tự." });
      if (db.prepare("SELECT count(*) AS n FROM playlists WHERE subject = ?").get(subject).n >= 30) {
        return reply(response, 409, { error: "Bạn đã có 30 playlist." });
      }
      const entry = db.prepare(`
        INSERT INTO playlists (subject, name) VALUES (?, ?)
        ON CONFLICT DO NOTHING RETURNING id, name
      `).get(subject, name);
      return entry ? reply(response, 201, { playlist: entry }) : reply(response, 409, { error: "Tên playlist đã tồn tại." });
    }
  }

  const match = /^\/api\/playlists\/(\d{1,15})(?:\/tracks(?:\/(\d{1,15}))?)?$/.exec(url);
  if (match) {
    const id = Number(match[1]);
    const entry = db.prepare("SELECT id FROM playlists WHERE id = ? AND subject = ?").get(id, subject);
    if (!entry) return reply(response, 404, { error: "Không tìm thấy playlist." });
    if (url.endsWith("/tracks")) return handleTracks(request, response, id);
    if (match[2]) return handleTrack(request, response, id, Number(match[2]));
    if (method === "DELETE") {
      db.prepare("DELETE FROM playlists WHERE id = ?").run(id);
      return reply(response, 200, {});
    }
    if (method === "PATCH") {
      const name = playlistName(await json(request));
      if (!name) return reply(response, 400, { error: "Tên playlist cần từ 1 đến 60 ký tự." });
      const result = db.prepare("UPDATE OR IGNORE playlists SET name = ? WHERE id = ? RETURNING id, name").get(name, id);
      return result ? reply(response, 200, { playlist: result }) : reply(response, 409, { error: "Tên playlist đã tồn tại." });
    }
  }
  return reply(response, 404, { error: "Không tìm thấy." });
}

function playlistName(body) {
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  return name.length <= 60 ? name : "";
}

function readTrack(body) {
  const { kind, youtubeId, title } = body || {};
  const pattern = kind === "video" ? /^[\w-]{11}$/ : /^[\w-]{10,100}$/;
  if (!["video", "playlist"].includes(kind) || typeof youtubeId !== "string" || !pattern.test(youtubeId) ||
      typeof title !== "string" || !title.trim() || title.length > 100) return null;
  return [kind, youtubeId, title.trim()];
}

async function handleTracks(request, response, list) {
  if (request.method === "GET") {
    return reply(response, 200, { items: db.prepare(
      "SELECT id, kind, youtube_id AS youtubeId, title FROM tracks WHERE playlist_id = ? ORDER BY id"
    ).all(list) });
  }
  if (request.method === "POST") {
    const track = readTrack(await json(request));
    if (!track) return reply(response, 400, { error: "Liên kết YouTube không hợp lệ." });
    if (db.prepare("SELECT count(*) AS n FROM tracks WHERE playlist_id = ?").get(list).n >= 100) {
      return reply(response, 409, { error: "Playlist đã đủ 100 mục." });
    }
    const item = db.prepare(`
      INSERT INTO tracks (playlist_id, kind, youtube_id, title) VALUES (?, ?, ?, ?)
      ON CONFLICT DO NOTHING RETURNING id, kind, youtube_id AS youtubeId, title
    `).get(list, ...track);
    return item ? reply(response, 201, { item }) : reply(response, 409, { error: "Mục này đã có trong playlist." });
  }
  return reply(response, 405, { error: "Yêu cầu không hợp lệ." });
}

async function handleTrack(request, response, list, id) {
  if (!db.prepare("SELECT id FROM tracks WHERE id = ? AND playlist_id = ?").get(id, list)) {
    return reply(response, 404, { error: "Không tìm thấy mục." });
  }
  if (request.method === "DELETE") {
    db.prepare("DELETE FROM tracks WHERE id = ? AND playlist_id = ?").run(id, list);
    return reply(response, 200, {});
  }
  if (request.method === "PATCH") {
    const track = readTrack(await json(request));
    if (!track) return reply(response, 400, { error: "Liên kết YouTube không hợp lệ." });
    const item = db.prepare(`
      UPDATE OR IGNORE tracks SET kind = ?, youtube_id = ?, title = ? WHERE id = ? AND playlist_id = ?
      RETURNING id, kind, youtube_id AS youtubeId, title
    `).get(...track, id, list);
    return item ? reply(response, 200, { item }) : reply(response, 409, { error: "Mục này đã có trong playlist." });
  }
  return reply(response, 405, { error: "Yêu cầu không hợp lệ." });
}

const searchTimes = new Map();
let searchDay;
let searchCount = 0;
async function searchYouTube(response, subject, query) {
  if (!youtubeKey) return reply(response, 503, { error: "Tìm kiếm chưa được bật. Bạn vẫn có thể dán link." });
  if (!query || query.length > 100) return reply(response, 400, { error: "Nhập từ khóa từ 1 đến 100 ký tự." });
  const time = Date.now();
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(time);
  if (searchDay !== day) {
    searchDay = day;
    searchCount = 0;
    searchTimes.clear();
  }
  if (time - (searchTimes.get(subject) || 0) < 5000 || searchCount >= 90) {
    return reply(response, 429, { error: "Đã đến giới hạn tìm kiếm. Thử lại sau." });
  }
  searchTimes.set(subject, time);
  searchCount++;
  const queryParams = new URLSearchParams({
    part: "snippet", type: "video", videoEmbeddable: "true", videoSyndicated: "true",
    maxResults: "3", q: query, regionCode: "VN", relevanceLanguage: "vi"
  });
  try {
    const result = await fetch("https://www.googleapis.com/youtube/v3/search?" + queryParams, {
      headers: { "x-goog-api-key": youtubeKey }, signal: AbortSignal.timeout(8000)
    });
    if (!result.ok) return reply(response, 502, { error: "YouTube chưa trả kết quả. Thử lại sau." });
    const data = await result.json();
    const items = (data.items || []).filter((item) => /^[\w-]{11}$/.test(item.id?.videoId || ""))
      .map((item) => ({ kind: "video", youtubeId: item.id.videoId, title: item.snippet.title.slice(0, 100) }));
    return reply(response, 200, { items });
  } catch {
    return reply(response, 502, { error: "Chưa kết nối được với YouTube." });
  }
}

createServer((request, response) => {
  handle(request, response).catch((error) => {
    if (!response.headersSent) {
      const invalid = error instanceof SyntaxError || error.message === "Request body too large";
      reply(response, invalid ? 400 : 500, { error: invalid ? "Dữ liệu không hợp lệ." : "Máy chủ gặp lỗi." });
    }
    if (!(error instanceof SyntaxError)) console.error(error.message);
  });
}).listen(3000);
