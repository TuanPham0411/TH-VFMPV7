const playlistForm = document.getElementById("playlist-form");
const videoUrl = document.getElementById("video-url");
const videoName = document.getElementById("video-name");
const playlistStatus = document.getElementById("playlist-status");
const playlist = document.getElementById("playlist");
const player = document.getElementById("player");
const stopVideo = document.getElementById("stop-video");
const playerStatus = document.getElementById("player-status");
const youtubeLink = document.getElementById("youtube-link");
const account = document.getElementById("account");
const signout = document.getElementById("signout");
const googleSignIn = document.getElementById("google-signin");
let items = [];
let activeItem;
let clientId;
let accountRevision = 0;
let youtubeSdk;
let youtubePlayer;
let playerFrame;
let pausePending = false;

function loadYouTubeSdk() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (youtubeSdk) return youtubeSdk;
  youtubeSdk = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    window.onYouTubeIframeAPIReady = () => resolve(window.YT);
    script.onerror = () => {
      script.remove();
      reject(new Error("Không tải được điều khiển YouTube."));
    };
    document.head.append(script);
  }).catch((error) => {
    youtubeSdk = undefined;
    throw error;
  });
  return youtubeSdk;
}

function clearPlayer() {
  youtubePlayer?.destroy();
  youtubePlayer = undefined;
  playerFrame = undefined;
  player.replaceChildren();
  stopVideo.hidden = true;
  playerStatus.hidden = true;
  document.body.classList.remove("has-player");
  pausePending = false;
  activeItem = undefined;
}

function pauseForInterruption() {
  if (!playerFrame) return;
  if (youtubePlayer?.pauseVideo) youtubePlayer.pauseVideo();
  else pausePending = true;
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) pauseForInterruption();
});
window.addEventListener("pagehide", pauseForInterruption);
stopVideo.addEventListener("click", clearPlayer);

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

async function play(item) {
  clearPlayer();
  activeItem = item.id;
  const frame = document.createElement("iframe");
  const base = "https://www.youtube-nocookie.com/embed/";
  const url = new URL(base + (item.kind === "video" ? item.youtubeId : "videoseries"));
  url.searchParams.set("autoplay", "1");
  url.searchParams.set("playsinline", "1");
  url.searchParams.set("enablejsapi", "1");
  url.searchParams.set("origin", window.location.origin);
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
  playerFrame = frame;
  player.replaceChildren(frame);
  stopVideo.hidden = false;
  document.body.classList.add("has-player");
  try {
    const yt = await loadYouTubeSdk();
    if (playerFrame !== frame) return;
    youtubePlayer = new yt.Player(frame, {
      events: {
        onReady({ target }) {
          if (playerFrame !== frame) return;
          if (document.hidden || pausePending) target.pauseVideo();
          pausePending = false;
        },
        onStateChange({ target, data }) {
          if (playerFrame === frame && data === yt.PlayerState.PLAYING && document.hidden) {
            target.pauseVideo();
          }
        },
        onError() {
          if (playerFrame !== frame) return;
          playerStatus.textContent = "Video không phát được trong khung nhúng. Hãy thử mở trên YouTube.";
          playerStatus.hidden = false;
        }
      }
    });
  } catch (error) {
    if (playerFrame !== frame) return;
    playerStatus.textContent = error.message;
    playerStatus.hidden = false;
  }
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
        if (activeItem === item.id) clearPlayer();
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
  account.hidden = signout.hidden = playlistForm.hidden = youtubeLink.hidden = !user;
  googleSignIn.hidden = Boolean(user);
  account.textContent = user?.name || "";
  items = [];
  clearPlayer();
  renderPlaylist();
  if (user) {
    const saved = await getJson("/api/playlist");
    if (revision !== accountRevision) return;
    items = saved.items;
    renderPlaylist();
    playlistStatus.textContent = "Danh sách phát được lưu trong tài khoản của bạn.";
  } else {
    playlistStatus.textContent = clientId ? "Lần đầu đăng nhập Google sẽ tạo tài khoản và danh sách phát riêng." :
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
