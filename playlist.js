const playlistForm = document.getElementById("playlist-form");
const videoUrl = document.getElementById("video-url");
const videoName = document.getElementById("video-name");
const playlistStatus = document.getElementById("playlist-status");
const playlist = document.getElementById("playlist");
const player = document.getElementById("player");
const media = document.getElementById("media");
const account = document.getElementById("account");
const signout = document.getElementById("signout");
const googleSignIn = document.getElementById("google-signin");
let items = [];
let activeItem;
let clientId;
let accountRevision = 0;

function parseYouTube(link) {
  let url;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (!["http:", "https:"].includes(url.protocol)) return null;
  const host = url.hostname;
  if (!["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be", "music.youtube.com"].includes(host)) return null;
  const list = url.searchParams.get("list");
  if (url.pathname === "/playlist" && /^[\w-]{10,100}$/.test(list || "")) {
    return { kind: "playlist", youtubeId: list };
  }
  const parts = url.pathname.split("/");
  const id = host === "youtu.be" ? parts[1] :
    ["shorts", "live", "embed"].includes(parts[1]) ? parts[2] : url.searchParams.get("v");
  return /^[\w-]{11}$/.test(id || "") ? { kind: "video", youtubeId: id } : null;
}

function play(item) {
  activeItem = item.id;
  const frame = document.createElement("iframe");
  const base = "https://www.youtube-nocookie.com/embed/";
  const url = new URL(base + (item.kind === "video" ? item.youtubeId : "videoseries"));
  url.searchParams.set("autoplay", "1");
  url.searchParams.set("playsinline", "1");
  if (item.kind === "playlist") {
    url.searchParams.set("list", item.youtubeId);
  } else {
    const nextVideos = items.slice(items.indexOf(item) + 1)
      .filter((entry) => entry.kind === "video").map((entry) => entry.youtubeId);
    if (nextVideos.length) url.searchParams.set("playlist", nextVideos.join(","));
  }
  frame.src = url.href;
  frame.title = item.title;
  frame.referrerPolicy = "strict-origin-when-cross-origin";
  frame.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
  frame.allowFullscreen = true;
  player.replaceChildren(frame);
}

function renderPlaylist() {
  playlist.replaceChildren();
  for (const item of items) {
    const row = document.createElement("li");
    const watch = document.createElement("button");
    watch.type = "button";
    watch.className = "secondary";
    watch.textContent = item.title;
    watch.addEventListener("click", () => play(item));

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "secondary";
    remove.textContent = "Xóa";
    remove.setAttribute("aria-label", "Xóa " + item.title);
    remove.addEventListener("click", async () => {
      remove.disabled = true;
      const revision = accountRevision;
      try {
        await getJson("/api/playlist/" + item.id, { method: "DELETE" });
        if (revision !== accountRevision) return;
        items = items.filter((entry) => entry.id !== item.id);
        if (activeItem === item.id) player.replaceChildren();
        renderPlaylist();
      } catch (error) {
        if (revision === accountRevision) playlistStatus.textContent = error.message;
        remove.disabled = false;
      }
    });
    row.append(watch, remove);
    playlist.append(row);
  }
}

async function showAccount(user) {
  const revision = ++accountRevision;
  account.hidden = signout.hidden = playlistForm.hidden = !user;
  googleSignIn.hidden = Boolean(user);
  account.textContent = user?.name || "";
  items = [];
  activeItem = undefined;
  player.replaceChildren();
  renderPlaylist();
  if (user) {
    const saved = await getJson("/api/playlist");
    if (revision !== accountRevision) return;
    items = saved.items;
    renderPlaylist();
    playlistStatus.textContent = "Danh sách phát được lưu trong tài khoản của bạn.";
  } else {
    playlistStatus.textContent = clientId ? "Đăng nhập để mở danh sách phát của bạn." :
      "Đăng nhập Google chưa được cấu hình.";
  }
}

function post(url, body = {}) {
  return getJson(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}

playlistForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const item = parseYouTube(videoUrl.value.trim());
  if (!item) {
    playlistStatus.textContent = "Hãy dán liên kết video hoặc playlist YouTube hợp lệ.";
    return;
  }
  const submit = playlistForm.querySelector("button");
  submit.disabled = true;
  const revision = accountRevision;
  try {
    const title = videoName.value.trim() || (item.kind === "video" ? "Video " : "Playlist ") + item.youtubeId;
    const saved = await post("/api/playlist", { ...item, title });
    if (revision !== accountRevision) return;
    items.push(saved.item);
    playlistForm.reset();
    renderPlaylist();
    playlistStatus.textContent = "Đã lưu vào danh sách phát.";
  } catch (error) {
    playlistStatus.textContent = error.message;
  } finally {
    submit.disabled = false;
  }
});

media.addEventListener("toggle", () => {
  if (!media.open) player.replaceChildren();
});

signout.addEventListener("click", async () => {
  try {
    await post("/api/logout");
    window.google?.accounts.id.disableAutoSelect();
    await showAccount(null);
  } catch (error) {
    playlistStatus.textContent = error.message;
  }
});

window.addEventListener("load", async () => {
  try {
    const session = await getJson("/api/session");
    clientId = session.clientId;
    await showAccount(session.user);
    if (!clientId) return;
    if (!window.google) {
      if (!session.user) playlistStatus.textContent = "Không tải được nút đăng nhập Google.";
      return;
    }
    window.google.accounts.id.initialize({
      client_id: clientId,
      callback: async ({ credential }) => {
        try {
          await showAccount((await post("/api/login", { credential })).user);
        } catch (error) {
          playlistStatus.textContent = error.message;
        }
      }
    });
    window.google.accounts.id.renderButton(googleSignIn, { theme: "outline", size: "large", locale: "vi" });
  } catch (error) {
    playlistStatus.textContent = error.message;
  }
});
