import { createServer } from "node:http";
import { createHash, randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { OAuth2Client } from "google-auth-library";

const clientId = process.env.GOOGLE_CLIENT_ID || "";
const origin = process.env.APP_ORIGIN || "https://mpv7.th.io.vn";
const google = new OAuth2Client(clientId);
const db = new DatabaseSync(process.env.DB_PATH || "/data/gps.sqlite");
const sessionAge = 60 * 60 * 24 * 14;
const cookieName = "__Host-mpv7_session";

db.exec(`
  PRAGMA journal_mode = WAL;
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
  const { method, url } = request;
  if (method !== "GET" && request.headers.origin !== origin) {
    return reply(response, 403, { error: "Yêu cầu không hợp lệ." });
  }

  const token = sessionToken(request);
  const session = token && db.prepare("SELECT subject, name FROM sessions WHERE hash = ? AND expires > ?")
    .get(hash(token), now());

  if (method === "GET" && url === "/api/session") {
    return reply(response, 200, { clientId, user: session ? { name: session.name } : null });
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
  if (!session) return reply(response, 401, { error: "Hãy đăng nhập để dùng playlist." });

  if (method === "GET" && url === "/api/playlist") {
    const items = db.prepare("SELECT id, kind, youtube_id AS youtubeId, title FROM playlist WHERE subject = ? ORDER BY id")
      .all(session.subject);
    return reply(response, 200, { items });
  }
  if (method === "POST" && url === "/api/playlist") {
    const { kind, youtubeId, title } = (await json(request)) || {};
    const pattern = kind === "video" ? /^[\w-]{11}$/ : /^[\w-]{10,100}$/;
    if (!["video", "playlist"].includes(kind) || typeof youtubeId !== "string" || !pattern.test(youtubeId) ||
        typeof title !== "string" || !title.trim() || title.length > 100) {
      return reply(response, 400, { error: "Liên kết YouTube không hợp lệ." });
    }
    const count = db.prepare("SELECT count(*) AS count FROM playlist WHERE subject = ?").get(session.subject).count;
    if (count >= 100) return reply(response, 409, { error: "Danh sách đã đủ 100 mục." });
    const item = db.prepare(`
      INSERT INTO playlist (subject, kind, youtube_id, title) VALUES (?, ?, ?, ?)
      ON CONFLICT DO NOTHING RETURNING id, kind, youtube_id AS youtubeId, title
    `).get(session.subject, kind, youtubeId, title.trim());
    if (!item) return reply(response, 409, { error: "Mục này đã có trong danh sách." });
    return reply(response, 201, { item });
  }
  const match = /^\/api\/playlist\/(\d{1,15})$/.exec(url);
  if (method === "DELETE" && match) {
    db.prepare("DELETE FROM playlist WHERE id = ? AND subject = ?").run(Number(match[1]), session.subject);
    return reply(response, 200, {});
  }
  return reply(response, 404, { error: "Không tìm thấy." });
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
