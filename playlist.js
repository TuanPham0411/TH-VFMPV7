const library = document.getElementById("library");
const listSelect = document.getElementById("playlist-select");
const playPlaylist = document.getElementById("play-playlist");
const shufflePlaylist = document.getElementById("shuffle-playlist");
const repeatPlaylist = document.getElementById("repeat-playlist");
const playlistStatus = document.getElementById("playlist-status");
const playlist = document.getElementById("playlist");
const queueNav = document.getElementById("queue-nav");
const queueCount = document.getElementById("queue-count");
const previousTrack = document.getElementById("previous-track");
const nextTrack = document.getElementById("next-track");
const backToPlaylist = document.getElementById("back-to-playlist");
const newPlaylist = document.getElementById("new-playlist");
const editPlaylist = document.getElementById("edit-playlist");
const deletePlaylist = document.getElementById("delete-playlist");
const newTrack = document.getElementById("new-track");
const searchForm = document.getElementById("search-form");
const searchQuery = document.getElementById("search-query");
const editor = document.getElementById("editor");
const editForm = document.getElementById("edit-form");
const editLink = document.getElementById("edit-link");
const editName = document.getElementById("edit-name");
const editMessage = document.getElementById("edit-message");
const editHeading = document.getElementById("edit-heading");
const editLinkLabel = document.getElementById("edit-link-label");
const suggestions = document.getElementById("search-suggestions");
const trackWidget = document.getElementById("track-widget");
const trackTitle = document.getElementById("track-title");
const trackArt = document.getElementById("track-art");
const playerPrevious = document.getElementById("player-prev");
const playerToggle = document.getElementById("player-toggle");
const playerNext = document.getElementById("player-next");
const rotatePlayer = document.getElementById("rotate-player");
const fullscreenPlayer = document.getElementById("fullscreen-player");
const openYouTubeTrack = document.getElementById("open-youtube-track");
const playbackPanel = document.querySelector(".playback");
const player = document.getElementById("player");
const stopVideo = document.getElementById("stop-video");
const playerStatus = document.getElementById("player-status");
const backgroundPlay = document.getElementById("background-play");
const mediaAccount = document.querySelector(".media-account");
const account = document.getElementById("account");
const accountButton = document.getElementById("account-button");
const loginStatus = document.getElementById("login-status");
const retryLogin = document.getElementById("retry-login");
const signout = document.getElementById("signout");
const googleSignIn = document.getElementById("google-signin");
let items = [];
let playlists = [];
let selectedList = null;
let searchItems = null;
let activeIndex = 0;
let saveEditor;
let tracksVersion = 0;
let activeItem;
let clientId;
let loginSetup;
let accountRevision = 0;
let youtubeSdk;
let youtubePlayer;
let playerFrame;
let playerReady = false;
let pausePending = false;
let playingItem;
let playingQueue = [];
let orderedPlayback = false;
let originalPlaylistOrder = [];
let shuffleEnabled = false;
let repeatMode = "off";
const repeatModes = ["off", "one", "all"];
const repeatLabels = { off: "Lặp", one: "Lặp 1", all: "Lặp vòng" };
try {
  const savedModes = JSON.parse(localStorage.getItem("mpv7-playback-modes") || "{}");
  shuffleEnabled = savedModes.shuffle === true;
  if (repeatModes.includes(savedModes.repeat)) repeatMode = savedModes.repeat;
} catch {}
let displayedVideo;
let searchTimer;
let searchAvailableAt = 0;
let searchSuggestionIndex = -1;
let suggestionItems = [];

function setPlaying(isPlaying) {
  document.body.classList.toggle("is-playing", isPlaying);
  playerToggle.firstElementChild.classList.toggle("art-pause", isPlaying);
  playerToggle.firstElementChild.classList.toggle("art-play", !isPlaying);
  playerToggle.setAttribute("aria-label", isPlaying ? "Tạm dừng" : "Phát");
  playerToggle.title = isPlaying ? "Tạm dừng" : "Phát";
}

function updateTrack(target) {
  if (!playingItem) return;
  const selectedId = parseYouTube(target?.getVideoUrl?.() || "")?.youtubeId ||
    (playingItem.kind === "video" ? playingItem.youtubeId : undefined);
  displayedVideo = selectedId;
  openYouTubeTrack.href = selectedId ? "https://www.youtube.com/watch?v=" + selectedId :
    "https://www.youtube.com/playlist?list=" + playingItem.youtubeId;
  const current = playingQueue.find((item) => item.youtubeId === selectedId);
  trackTitle.textContent = target?.getVideoData?.()?.title || current?.title || playingItem.title;
  trackTitle.title = trackTitle.textContent;
  trackArt.hidden = !selectedId;
  if (selectedId) trackArt.src = "https://i.ytimg.com/vi/" + selectedId + "/mqdefault.jpg";
  const position = playingQueue.indexOf(currentQueueItem());
  const remoteIndex = target?.getPlaylistIndex?.() ?? -1;
  const remoteLength = target?.getPlaylist?.()?.length ?? 0;
  const canWrap = orderedPlayback && repeatMode === "all" && playingQueue.length > 1;
  playerPrevious.disabled = !canWrap && position < 1 && remoteIndex < 1;
  playerNext.disabled = !canWrap && (position < 0 || position >= playingQueue.length - 1) &&
    (remoteIndex < 0 || remoteIndex >= remoteLength - 1);
}

function currentQueueItem() {
  return playingItem?.kind === "playlist" ? playingItem :
    playingQueue.find((item) => item.kind === "video" && item.youtubeId === displayedVideo) || playingItem;
}

function queuedNeighbor(step) {
  const current = playingQueue.indexOf(currentQueueItem());
  if (current < 0) return null;
  const index = current + step;
  const wrap = orderedPlayback && repeatMode === "all";
  return playingQueue[wrap ? (index + playingQueue.length) % playingQueue.length : index];
}

function transitionQueueItem(next) {
  if (!next) return;
  if (!orderedPlayback || !playerReady ||
      (next.kind === "video" ? !youtubePlayer?.loadVideoById : !youtubePlayer?.loadPlaylist)) {
    play(next, playingQueue, orderedPlayback, originalPlaylistOrder);
    return;
  }
  playingItem = next;
  activeItem = next.id;
  displayedVideo = undefined;
  playerFrame.title = next.title;
  playerStatus.hidden = true;
  updateTrack();
  if (next.kind === "video") youtubePlayer.loadVideoById(next.youtubeId);
  else youtubePlayer.loadPlaylist({ list: next.youtubeId, listType: "playlist" });
}

function shuffledPlaylist(queue) {
  const order = [...queue];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

function updatePlaybackModes() {
  shufflePlaylist.setAttribute("aria-pressed", String(shuffleEnabled));
  repeatPlaylist.textContent = repeatLabels[repeatMode];
  repeatPlaylist.setAttribute("aria-pressed", String(repeatMode !== "off"));
  const description = repeatMode === "off" ? "Tắt lặp lại" : repeatMode === "one" ? "Lặp một bài" : "Lặp cả playlist";
  repeatPlaylist.setAttribute("aria-label", description + ". Bấm để đổi chế độ.");
  repeatPlaylist.title = description;
  if (orderedPlayback) updateTrack(youtubePlayer);
}

function savePlaybackModes() {
  try { localStorage.setItem("mpv7-playback-modes", JSON.stringify({ shuffle: shuffleEnabled, repeat: repeatMode })); } catch {}
  updatePlaybackModes();
}

shufflePlaylist.addEventListener("click", () => {
  shuffleEnabled = !shuffleEnabled;
  if (orderedPlayback) {
    const current = currentQueueItem();
    playingQueue = shuffleEnabled ? [current, ...shuffledPlaylist(originalPlaylistOrder.filter((item) => item !== current))] : [...originalPlaylistOrder];
  }
  savePlaybackModes();
});
repeatPlaylist.addEventListener("click", () => {
  repeatMode = repeatModes[(repeatModes.indexOf(repeatMode) + 1) % repeatModes.length];
  savePlaybackModes();
});
updatePlaybackModes();

function stepPlayback(step) {
  if (!playingItem) return;
  if (!document.body.classList.contains("media-tab")) showDashboardTab(false);
  const remoteIndex = youtubePlayer?.getPlaylistIndex?.() ?? -1;
  const remoteLength = youtubePlayer?.getPlaylist?.()?.length ?? 0;
  const remoteNext = remoteIndex + step;
  if (remoteIndex >= 0 && remoteNext >= 0 && remoteNext < remoteLength) {
    if (step < 0) youtubePlayer.previousVideo();
    else youtubePlayer.nextVideo();
    return;
  }
  transitionQueueItem(queuedNeighbor(step));
}

function expandPlayer(expanded) {
  document.body.classList.toggle("player-expanded", expanded);
  fullscreenPlayer.setAttribute("aria-label", expanded ? "Thoát toàn màn hình" : "Toàn màn hình phát");
  fullscreenPlayer.title = fullscreenPlayer.getAttribute("aria-label");
  fullscreenPlayer.firstElementChild.classList.toggle("art-close", expanded);
  fullscreenPlayer.firstElementChild.classList.toggle("art-fullscreen", !expanded);
}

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
  playerReady = false;
  player.replaceChildren();
  stopVideo.hidden = backgroundPlay.hidden = openYouTubeTrack.hidden = true;
  trackWidget.hidden = playerPrevious.hidden = playerToggle.hidden = playerNext.hidden = rotatePlayer.hidden = fullscreenPlayer.hidden = true;
  playingItem = displayedVideo = undefined;
  playingQueue = [];
  orderedPlayback = false;
  originalPlaylistOrder = [];
  setPlaying(false);
  expandPlayer(false);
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

window.addEventListener("mpv7tabchange", ({ detail }) => {
  if (!detail.showGps || !playerFrame) return;
  if (playerReady) pauseForInterruption();
  else {
    // An iframe without a ready API cannot be reliably paused before hiding it.
    youtubePlayer?.destroy();
    youtubePlayer = undefined;
    playerFrame = undefined;
    player.replaceChildren();
    playerToggle.disabled = false;
  }
  setPlaying(false);
});

document.addEventListener("visibilitychange", () => {
  if (document.hidden) pauseForInterruption();
});
window.addEventListener("pagehide", pauseForInterruption);
stopVideo.addEventListener("click", clearPlayer);
backgroundPlay.addEventListener("click", () => showDashboardTab(true));
playerPrevious.addEventListener("click", () => stepPlayback(-1));
playerNext.addEventListener("click", () => stepPlayback(1));
playerToggle.addEventListener("click", () => {
  if (!playingItem) return;
  if (!document.body.classList.contains("media-tab")) showDashboardTab(false);
  if (!playerFrame) {
    play(currentQueueItem(), playingQueue, orderedPlayback, originalPlaylistOrder);
    return;
  }
  if (!playerReady) return;
  if (youtubePlayer.getPlayerState() === 1 || youtubePlayer.getPlayerState() === 3) youtubePlayer.pauseVideo();
  else youtubePlayer.playVideo();
});
rotatePlayer.addEventListener("click", () => {
  const portrait = playbackPanel.classList.toggle("portrait-player");
  rotatePlayer.setAttribute("aria-pressed", String(portrait));
});
fullscreenPlayer.addEventListener("click", async () => {
  const expanded = !document.body.classList.contains("player-expanded");
  expandPlayer(expanded);
  try {
    if (expanded) await playbackPanel.requestFullscreen?.();
    else if (document.fullscreenElement === playbackPanel) await document.exitFullscreen();
  } catch {
    // Use an expanded viewport layout when native fullscreen is unavailable.
  }
});
document.addEventListener("fullscreenchange", () => {
  if (!document.fullscreenElement) expandPlayer(false);
});
window.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || !document.body.classList.contains("player-expanded")) return;
  expandPlayer(false);
  if (document.fullscreenElement === playbackPanel) document.exitFullscreen().catch(() => {});
});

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

async function play(item, queue = items.includes(item) ? [...items] : [item], ordered = false, originalOrder = queue) {
  clearPlayer();
  playingItem = item;
  playingQueue = queue;
  orderedPlayback = ordered;
  originalPlaylistOrder = originalOrder;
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
  } else if (!ordered) {
    const nextVideos = queue.slice(queue.indexOf(item) + 1)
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
  stopVideo.hidden = backgroundPlay.hidden = openYouTubeTrack.hidden = false;
  trackWidget.hidden = playerPrevious.hidden = playerToggle.hidden = playerNext.hidden = rotatePlayer.hidden = fullscreenPlayer.hidden = false;
  playerToggle.disabled = true;
  updateTrack();
  document.body.classList.add("has-player");
  try {
    const yt = await loadYouTubeSdk();
    if (playerFrame !== frame) return;
    youtubePlayer = new yt.Player(frame, {
      events: {
        onReady({ target }) {
          if (playerFrame !== frame) return;
          playerReady = true;
          playerToggle.disabled = false;
          updateTrack(target);
          if (document.hidden || pausePending || !document.body.classList.contains("media-tab")) target.pauseVideo();
          pausePending = false;
        },
        onStateChange({ target, data }) {
          if (playerFrame !== frame) return;
          const isPlaying = data === yt.PlayerState.PLAYING;
          setPlaying(isPlaying);
          updateTrack(target);
          if (isPlaying && (document.hidden || !document.body.classList.contains("media-tab"))) target.pauseVideo();
          if (orderedPlayback && data === yt.PlayerState.ENDED && !document.hidden && document.body.classList.contains("media-tab")) {
            const remoteIndex = target.getPlaylistIndex?.() ?? -1;
            const remoteLength = target.getPlaylist?.()?.length ?? 0;
            if (repeatMode === "one") {
              if (remoteIndex >= 0 && remoteLength > 1 && target.playVideoAt) target.playVideoAt(remoteIndex);
              else if (target.seekTo) {
                target.seekTo(0, true);
                target.playVideo();
              } else play(currentQueueItem(), playingQueue, true, originalPlaylistOrder);
              return;
            }
            if (playingItem.kind === "playlist" && remoteIndex >= 0 && remoteIndex < remoteLength - 1) return;
            transitionQueueItem(queuedNeighbor(1));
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

function requestJson(path, method, body = {}) {
  return getJson(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}
const post = (path, body) => requestJson(path, "POST", body);
const listPath = (list) => "/api/playlists/" + list.id;
const tracksPath = (list) => listPath(list) + "/tracks";
const trackPath = (list, item) => tracksPath(list) + "/" + item.id;

function makeButton(label, description, action) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "secondary";
  const actionArt = { "✎": "edit", "×": "trash" }[label];
  if (actionArt) {
    const icon = document.createElement("span");
    icon.className = "art-icon art-" + actionArt;
    icon.setAttribute("aria-hidden", "true");
    button.append(icon);
  } else {
    button.textContent = label;
  }
  button.title = description;
  button.setAttribute("aria-label", description);
  button.addEventListener("click", action);
  return button;
}

function renderPlaylist() {
  playPlaylist.disabled = !selectedList || !items.length;
  shufflePlaylist.disabled = repeatPlaylist.disabled = playPlaylist.disabled;
  const queue = searchItems || items;
  const isSearch = searchItems !== null;
  activeIndex = Math.max(0, Math.min(activeIndex, queue.length - 1));
  playlist.replaceChildren();
  const item = queue[activeIndex];
  if (item) {
    const row = document.createElement("li");
    const watch = makeButton(item.title, "Phát " + item.title, () => play(item));
    row.append(watch);
    if (isSearch) {
      const add = makeButton("＋ Lưu", "Lưu vào playlist đã chọn", () => openAddResult(item));
      row.append(add);
    } else {
      row.append(
        makeButton("✎", "Sửa " + item.title, () => openTrackEditor(item)),
        makeButton("×", "Xóa " + item.title, () => removeTrack(item))
      );
    }
    playlist.append(row);
  }
  queueNav.hidden = !isSearch && !queue.length;
  queueCount.textContent = queue.length ? (activeIndex + 1) + " / " + queue.length : "0";
  previousTrack.disabled = activeIndex === 0;
  nextTrack.disabled = activeIndex >= queue.length - 1;
  backToPlaylist.hidden = !isSearch;
}

function showLists() {
  listSelect.replaceChildren();
  if (!playlists.length) listSelect.add(new Option("Chưa có playlist", ""));
  for (const entry of playlists) listSelect.add(new Option(entry.name, String(entry.id)));
  listSelect.value = selectedList ? String(selectedList.id) : "";
  listSelect.disabled = editPlaylist.disabled = deletePlaylist.disabled = newTrack.disabled = !selectedList;
}

async function selectList(list, { keepSearch = false } = {}) {
  const version = ++tracksVersion;
  selectedList = list;
  showLists();
  if (!keepSearch) {
    searchItems = null;
    activeIndex = 0;
  }
  items = [];
  renderPlaylist();
  if (!list) return;
  const saved = await getJson(tracksPath(list));
  if (version !== tracksVersion) return;
  items = saved.items;
  renderPlaylist();
}

async function safely(action) {
  const revision = accountRevision;
  try {
    playlistStatus.textContent = "";
    await action();
  } catch (error) {
    if (revision === accountRevision) playlistStatus.textContent = error.message;
  }
}

function openEditor(heading, { link, name, linkEnabled, linkRequired, nameLimit = 100 }, save) {
  editHeading.textContent = heading;
  editLinkLabel.hidden = !linkEnabled;
  editLink.disabled = !linkEnabled;
  editLink.required = Boolean(linkRequired);
  editLink.value = link || "";
  editName.value = name || "";
  editName.maxLength = nameLimit;
  editMessage.textContent = "";
  saveEditor = save;
  editor.showModal();
}

function openListEditor(list) {
  const revision = accountRevision;
  openEditor(list ? "Đổi tên playlist" : "Tạo playlist", { name: list?.name, nameLimit: 60 }, async (name) => {
    if (!name) throw new Error("Hãy nhập tên playlist.");
    const result = list ? await requestJson(listPath(list), "PATCH", { name }) : await post("/api/playlists", { name });
    if (revision !== accountRevision) return;
    playlists = list ? playlists.map((entry) => entry.id === list.id ? result.playlist : entry) : [...playlists, result.playlist];
    await selectList(result.playlist, { keepSearch: searchItems !== null });
  });
}

function openTrackEditor(item) {
  const list = selectedList;
  if (!list) return;
  const revision = accountRevision;
  const link = item ? "https://www.youtube.com/" + (item.kind === "video" ? "watch?v=" : "playlist?list=") + item.youtubeId : "";
  openEditor(item ? "Sửa mục" : "Thêm link", { link, name: item?.title, linkEnabled: true, linkRequired: true }, async (name, url) => {
    const data = parseYouTube(url);
    if (!data) throw new Error("Nhập link YouTube hợp lệ.");
    data.title = name || (data.kind === "video" ? "Video " : "Playlist ") + data.youtubeId;
    if (item) await requestJson(trackPath(list, item), "PATCH", data);
    else await post(tracksPath(list), data);
    if (revision === accountRevision) await selectList(list);
  });
}

function openAddResult(item) {
  const list = selectedList;
  if (!list) {
    playlistStatus.textContent = "Tạo playlist bằng nút ＋ trước khi lưu.";
    return;
  }
  safely(async () => {
    const revision = accountRevision;
    await post(tracksPath(list), item);
    if (revision !== accountRevision) return;
    if (selectedList?.id === list.id) await selectList(list, { keepSearch: true });
    playlistStatus.textContent = "Đã lưu vào " + list.name + ".";
  });
}

function removeTrack(item) {
  const list = selectedList;
  if (!list || !window.confirm("Xóa mục “" + item.title + "”?")) return;
  safely(async () => {
    const revision = accountRevision;
    await getJson(trackPath(list, item), { method: "DELETE" });
    if (revision !== accountRevision) return;
    if (activeItem === item.id) clearPlayer();
    items = items.filter((entry) => entry.id !== item.id);
    renderPlaylist();
  });
}

async function showAccount(user) {
  const revision = ++accountRevision;
  ++tracksVersion;
  account.hidden = signout.hidden = library.hidden = !user;
  mediaAccount.hidden = Boolean(user);
  googleSignIn.hidden = Boolean(user);
  account.textContent = user?.name || "";
  accountButton.textContent = user ? "Tài khoản" : "Đăng nhập Google";
  loginStatus.hidden = Boolean(user);
  playlists = [];
  selectedList = null;
  items = [];
  searchItems = null;
  activeIndex = 0;
  clearTimeout(searchTimer);
  closeSuggestions();
  if (editor.open) editor.close();
  clearPlayer();
  showLists();
  renderPlaylist();
  if (user) {
    const data = await getJson("/api/playlists");
    if (revision !== accountRevision) return;
    playlists = data.playlists;
    await selectList(playlists[0] || null);
    if (revision === accountRevision) playlistStatus.textContent = playlists.length ? "" : "Bấm ＋ để tạo playlist.";
  } else {
    playlistStatus.textContent = "";
  }
}

playPlaylist.addEventListener("click", () => {
  if (playPlaylist.disabled) return;
  searchItems = null;
  activeIndex = 0;
  renderPlaylist();
  const original = [...items];
  const queue = shuffleEnabled ? shuffledPlaylist(original) : original;
  play(queue[0], queue, true, original);
});
listSelect.addEventListener("change", () => safely(() =>
  selectList(playlists.find((entry) => entry.id === Number(listSelect.value)), { keepSearch: searchItems !== null })
));
newPlaylist.addEventListener("click", () => openListEditor(null));
editPlaylist.addEventListener("click", () => { if (selectedList) openListEditor(selectedList); });
newTrack.addEventListener("click", () => openTrackEditor(null));
deletePlaylist.addEventListener("click", () => {
  const list = selectedList;
  if (!list || !window.confirm("Xóa playlist “" + list.name + "” và các link trong đó?")) return;
  safely(async () => {
    const revision = accountRevision;
    await getJson(listPath(list), { method: "DELETE" });
    if (revision !== accountRevision) return;
    playlists = playlists.filter((entry) => entry.id !== list.id);
    clearPlayer();
    await selectList(playlists[0] || null);
  });
});

document.getElementById("cancel-edit").addEventListener("click", () => editor.close());
editForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const submit = editForm.querySelector('[type="submit"]');
  submit.disabled = true;
  try {
    await saveEditor(editName.value.trim(), editLink.value.trim());
    editor.close();
  } catch (error) {
    editMessage.textContent = error.message;
  } finally {
    submit.disabled = false;
  }
});

previousTrack.addEventListener("click", () => { activeIndex--; renderPlaylist(); });
nextTrack.addEventListener("click", () => { activeIndex++; renderPlaylist(); });
backToPlaylist.addEventListener("click", () => { searchItems = null; activeIndex = 0; renderPlaylist(); });
function closeSuggestions() {
  suggestions.hidden = true;
  searchSuggestionIndex = -1;
  searchQuery.setAttribute("aria-expanded", "false");
  searchQuery.removeAttribute("aria-activedescendant");
}

function chooseSuggestion(index) {
  if (!suggestionItems[index]) return;
  searchItems = suggestionItems;
  activeIndex = index;
  searchQuery.value = suggestionItems[index].title;
  renderPlaylist();
  closeSuggestions();
}

function showSuggestions(results) {
  suggestionItems = results.slice(0, 3);
  suggestions.replaceChildren();
  suggestionItems.forEach((item, index) => {
    const option = makeButton(item.title, item.title, () => chooseSuggestion(index));
    option.id = "search-option-" + index;
    option.setAttribute("role", "option");
    option.setAttribute("aria-selected", "false");
    option.tabIndex = -1;
    suggestions.append(option);
  });
  suggestions.hidden = !suggestionItems.length;
  searchSuggestionIndex = -1;
  searchQuery.setAttribute("aria-expanded", String(suggestionItems.length > 0));
}

function scheduleSearch(delay) {
  clearTimeout(searchTimer);
  const query = searchQuery.value.trim();
  if (!query) return;
  const wait = Math.max(delay, searchAvailableAt - Date.now());
  searchTimer = setTimeout(() => safely(async () => {
    const revision = accountRevision;
    const submit = searchForm.querySelector("button");
    submit.disabled = true;
    searchAvailableAt = Date.now() + 5200;
    try {
      const { items: matches } = await getJson("/api/youtube?q=" + encodeURIComponent(query));
      if (revision !== accountRevision || searchQuery.value.trim() !== query) return;
      showSuggestions(matches);
      if (!suggestionItems.length) playlistStatus.textContent = "Không có video phù hợp.";
    } finally {
      submit.disabled = false;
    }
  }), wait);
}

searchForm.addEventListener("submit", (event) => {
  event.preventDefault();
  scheduleSearch(0);
});
searchQuery.addEventListener("input", () => {
  closeSuggestions();
  scheduleSearch(750);
});
searchQuery.addEventListener("keydown", (event) => {
  if (suggestions.hidden) return;
  if (event.key === "Escape") {
    closeSuggestions();
    return;
  }
  if (event.key === "Enter" && searchSuggestionIndex >= 0) {
    event.preventDefault();
    chooseSuggestion(searchSuggestionIndex);
    return;
  }
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  event.preventDefault();
  const direction = event.key === "ArrowDown" ? 1 : -1;
  searchSuggestionIndex = (searchSuggestionIndex + direction + suggestionItems.length) % suggestionItems.length;
  for (const [index, option] of Array.from(suggestions.children).entries()) {
    option.setAttribute("aria-selected", String(index === searchSuggestionIndex));
  }
  searchQuery.setAttribute("aria-activedescendant", "search-option-" + searchSuggestionIndex);
});
document.addEventListener("click", (event) => {
  if (!searchForm.contains(event.target)) closeSuggestions();
});

signout.addEventListener("click", async () => {
  try {
    await post("/api/logout");
    window.google?.accounts.id.disableAutoSelect();
    await showAccount(null);
    await initializeLogin();
  } catch (error) {
    playlistStatus.textContent = error.message;
  }
});

function loadGoogleIdentity() {
  if (window.google?.accounts?.id) return Promise.resolve(window.google.accounts.id);
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.setAttribute("data-cfasync", "false");
    const timeout = setTimeout(() => fail(), 10000);

    function fail() {
      clearTimeout(timeout);
      script.remove();
      reject(new Error("Trình duyệt chưa tải được nút Google. Bạn có thể thử lại."));
    }

    script.onload = () => {
      clearTimeout(timeout);
      if (window.google?.accounts?.id) resolve(window.google.accounts.id);
      else fail();
    };
    script.onerror = fail;
    document.head.append(script);
  });
}

function initializeLogin() {
  if (loginSetup) return loginSetup;
  retryLogin.hidden = true;
  loginStatus.textContent = "Đang kiểm tra đăng nhập…";
  loginSetup = (async () => {
    try {
      const session = await getJson("/api/session", { signal: AbortSignal.timeout(10000) });
      clientId = session.clientId;
      await showAccount(session.user);
      if (session.user) return;
      if (!clientId) {
        loginStatus.textContent = "Đăng nhập Google chưa bật trên server. Quản trị viên cần cấu hình GOOGLE_CLIENT_ID.";
        return;
      }
      const provider = await loadGoogleIdentity();
      provider.initialize({
        client_id: clientId,
        callback: async ({ credential }) => {
          try {
            await showAccount((await post("/api/login", { credential })).user);
          } catch (error) {
            loginStatus.textContent = error.message;
          }
        }
      });
      googleSignIn.replaceChildren();
      provider.renderButton(googleSignIn, { theme: "outline", size: "large", locale: "vi" });
      loginStatus.textContent = "Lần đầu đăng nhập Google sẽ tạo tài khoản và danh sách phát riêng.";
    } catch (error) {
      loginStatus.textContent = error.message || "Không kết nối được với dịch vụ đăng nhập.";
      retryLogin.hidden = false;
    }
  })().finally(() => { loginSetup = undefined; });
  return loginSetup;
}

accountButton.addEventListener("click", () => {
  showDashboardTab(false);
  if (!account.hidden) {
    mediaAccount.hidden = !mediaAccount.hidden;
    return;
  }
  if (googleSignIn.childElementCount) return;
  initializeLogin();
});
retryLogin.addEventListener("click", initializeLogin);
initializeLogin();
