const area = document.getElementById("area");
const roadArea = document.getElementById("road-area");
const temperature = document.getElementById("temperature");
const weather = document.getElementById("weather");
const weatherArt = document.getElementById("weather-art");
const conditionsStatus = document.getElementById("conditions-status");
const initialConditionsStatus = conditionsStatus.textContent.trim();
let lastLookup;
let lookup;

function weatherText(code) {
  if (code === 0) return "Trời quang";
  if (code <= 2) return "Có mây";
  if (code === 3) return "Nhiều mây";
  if (code <= 48) return "Sương mù";
  if (code <= 57) return "Mưa phùn";
  if (code <= 67) return "Mưa";
  if (code <= 77) return "Tuyết";
  if (code <= 82) return "Mưa rào";
  if (code <= 86) return "Mưa tuyết";
  return "Dông";
}

function compactPlace(value) {
  return value?.trim()
    .replace(/^(?:(?:Thành phố|TP\.?)\s*)?Hồ Chí Minh(?: City)?$/iu, "TP.HCM")
    .replace(/^Ho Chi Minh(?: City)?$/iu, "TP.HCM")
    .replace(/^(?:Việt Nam|Vietnam)$/iu, "VN")
    .replace(/^Thành phố\s+/iu, "TP. ")
    .replace(/^Tỉnh\s+/iu, "") || "";
}

async function getJson(url, options) {
  const response = await fetch(url, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Không tải được dữ liệu.");
  return data;
}

window.addEventListener("gpsfix", async ({ detail: coords }) => {
  if (coords.accuracy > 2000) return;
  const time = Date.now();
  const elapsed = lastLookup ? time - lastLookup.time : Infinity;
  if (elapsed < 60000 || (elapsed < 600000 && distanceMeters(lastLookup.coords, coords) < 3000)) return;
  lastLookup = { coords, time };
  lookup?.abort();
  const request = new AbortController();
  lookup = request;
  const options = { signal: AbortSignal.any([request.signal, AbortSignal.timeout(10000)]) };
  const latitude = coords.latitude.toFixed(2);
  const longitude = coords.longitude.toFixed(2);
  conditionsStatus.textContent = "Đang cập nhật khu vực và thời tiết…";

  const [forecast, place] = await Promise.allSettled([
    getJson("https://api.open-meteo.com/v1/forecast?latitude=" + latitude + "&longitude=" + longitude +
      "&current=temperature_2m,weather_code", options),
    getJson("https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=" + latitude +
      "&longitude=" + longitude + "&localityLanguage=vi", options)
  ]);
  if (request.signal.aborted) return;
  const current = forecast.value?.current;
  const location = place.value;
  temperature.textContent = Number.isFinite(current?.temperature_2m) ? number.format(current.temperature_2m) + " °C" : "—";
  const code = current?.weather_code;
  weather.textContent = Number.isFinite(code) ? weatherText(code) : "—";
  weatherArt.hidden = !Number.isFinite(code);
  weatherArt.className = "art-icon art-" + (code === 0 ? "sun" : code <= 2 ? "partly" : code <= 48 ? "cloud" : code < 95 ? "rain" : "storm");
  area.textContent = location
    ? [...new Set([location.locality || location.city, location.principalSubdivision, location.countryName].map(compactPlace).filter(Boolean))].join(", ") || "—"
    : "—";
  roadArea.textContent = compactPlace(location?.locality || location?.city || location?.principalSubdivision) || "Chưa rõ";
  conditionsStatus.hidden = Boolean(current && location);
  conditionsStatus.textContent = current && location ? "Theo GPS" : "Chưa đủ dữ liệu khu vực.";
});

window.addEventListener("gpsstop", () => {
  lookup?.abort();
  lastLookup = undefined;
  for (const field of [temperature, weather, area]) field.textContent = "—";
  weatherArt.hidden = true;
  roadArea.textContent = "Chưa rõ";
  conditionsStatus.hidden = false;
  conditionsStatus.textContent = initialConditionsStatus;
});

const modeSwitch = document.getElementById("mode-switch");
const modeStorageKey = "mpv7-display-mode";

function chooseDisplayMode(mode) {
  const isCar = mode === "car";
  setGpsMode(mode);
  document.body.classList.toggle("car-mode", isCar);
  modeSwitch.setAttribute("aria-checked", String(isCar));
  window.dispatchEvent(new Event("mpv7modechange"));
  try {
    localStorage.setItem(modeStorageKey, mode);
  } catch {
    // The controls still work with browser storage disabled.
  }
}

modeSwitch.addEventListener("click", () => {
  chooseDisplayMode(modeSwitch.getAttribute("aria-checked") === "true" ? "phone" : "car");
});
try {
  if (localStorage.getItem(modeStorageKey) === "car") chooseDisplayMode("car");
} catch {
  // Use the default mode with browser storage disabled.
}

const dashboardTab = document.getElementById("dashboard-tab");
const youtubeTab = document.getElementById("youtube-tab");
const dashboardView = document.getElementById("dashboard-view");
const mediaView = document.getElementById("media");

const chargingTab = document.getElementById("charging-tab");
const chargingView = document.getElementById("charging-view");
const voiceTab = document.getElementById("voice-chat-tab");
const voiceView = document.getElementById("voice-chat-view");

function showAppTab(tab) {
  window.dispatchEvent(new CustomEvent("mpv7tabchange", { detail: { tab, showGps: tab !== "youtube" } }));
  document.body.classList.toggle("media-tab", tab === "youtube");
  document.body.classList.toggle("charging-tab", tab === "charging");
  document.body.classList.toggle("voice-tab", tab === "voice");
  dashboardView.hidden = tab !== "gps";
  mediaView.hidden = tab !== "youtube";
  chargingView.hidden = tab !== "charging";
  voiceView.hidden = tab !== "voice";
  dashboardTab.toggleAttribute("aria-current", tab === "gps");
  youtubeTab.toggleAttribute("aria-current", tab === "youtube");
  chargingTab.toggleAttribute("aria-current", tab === "charging");
  voiceTab.toggleAttribute("aria-current", tab === "voice");
}

function showDashboardTab(showGps) {
  showAppTab(showGps ? "gps" : "youtube");
}

dashboardTab.addEventListener("click", () => showAppTab("gps"));
youtubeTab.addEventListener("click", () => showAppTab("youtube"));
chargingTab.addEventListener("click", () => showAppTab("charging"));
voiceTab.addEventListener("click", () => showAppTab("voice"));

const settings = document.getElementById("ui-settings");
const settingsButton = document.getElementById("settings-button");
const settingsKey = "mpv7-ui-settings";
const preferences = {
  theme: "dark", accent: "mint", font: "geist", size: "normal", style: "glass"
};
const appearanceFields = Object.fromEntries(Object.keys(preferences)
  .map((key) => [key, document.getElementById("setting-" + key)]));
const themeToggle = document.getElementById("theme-toggle");
const lightPreference = window.matchMedia("(prefers-color-scheme: light)");

function applyAppearance() {
  const { theme, ...appearance } = preferences;
  const light = theme === "light" || (theme === "auto" && lightPreference.matches);
  Object.assign(document.documentElement.dataset, appearance, { theme: light ? "light" : "dark" });
  document.querySelector('meta[name="theme-color"]').content = light ? "#eaf3f7" : "#080f1b";
  themeToggle.firstElementChild.classList.toggle("art-moon", light);
  themeToggle.firstElementChild.classList.toggle("art-sun", !light);
  themeToggle.setAttribute("aria-label", light ? "Đổi sang giao diện đêm" : "Đổi sang giao diện ngày");
}

try {
  const saved = JSON.parse(localStorage.getItem(settingsKey) || "{}");
  const oldTheme = localStorage.getItem("mpv7-color-theme");
  for (const [key, field] of Object.entries(appearanceFields)) {
    const value = saved?.[key] ?? (key === "theme" ? oldTheme : null);
    if (Array.from(field.options).some((option) => option.value === value)) preferences[key] = value;
  }
} catch {
  // Use the built-in presets if storage is unavailable.
}

for (const [key, field] of Object.entries(appearanceFields)) {
  field.value = preferences[key];
  field.addEventListener("change", () => {
    preferences[key] = field.value;
    applyAppearance();
    saveAppearance();
  });
}
function saveAppearance() {
  try { localStorage.setItem(settingsKey, JSON.stringify(preferences)); } catch {}
}
themeToggle.addEventListener("click", () => {
  preferences.theme = document.documentElement.dataset.theme === "light" ? "dark" : "light";
  appearanceFields.theme.value = preferences.theme;
  applyAppearance();
  saveAppearance();
});
settingsButton.addEventListener("click", () => {
  frameMode.value = modeSwitch.getAttribute("aria-checked") === "true" ? "car" : "phone";
  renderFrameFields();
  settings.showModal();
});
lightPreference.addEventListener?.("change", applyAppearance);
applyAppearance();

const viewportShell = document.querySelector("main");
const themeBackdrop = document.querySelector(".backdrop");
const frameMode = document.getElementById("frame-mode");
const framePreset = document.getElementById("frame-preset");
const framePreview = document.getElementById("frame-preview");
const frameFields = Object.fromEntries(["width", "height", "x", "y"].map((key) => [key, document.getElementById("frame-" + key)]));
const safeFrameKey = "mpv7-safe-frames";
const framePresets = {
  auto: [0, 0], iphone: [430, 932], "car-compact": [1024, 600], "car-wide": [1280, 720]
};
const frameLimits = {
  width: [280, 3840], height: [220, 3840], x: [0, 120], y: [0, 120]
};
const blankFrame = { preset: "auto", width: 0, height: 0, x: 0, y: 0 };

function boundedFrame(frame) {
  const clean = { ...blankFrame };
  if (frame?.preset === "custom" || Object.prototype.hasOwnProperty.call(framePresets, frame?.preset)) clean.preset = frame.preset;
  for (const [key, [min, max]] of Object.entries(frameLimits)) {
    const value = Number(frame?.[key]);
    if (Number.isFinite(value) && value > 0) clean[key] = Math.round(Math.max(min, Math.min(max, value)));
  }
  return clean;
}

let safeFrames = { phone: { ...blankFrame }, car: { ...blankFrame } };
try {
  const saved = JSON.parse(localStorage.getItem(safeFrameKey) || "{}");
  safeFrames = { phone: boundedFrame(saved?.phone), car: boundedFrame(saved?.car) };
} catch {}

const appearanceTab = document.getElementById("settings-appearance-tab");
const frameTab = document.getElementById("settings-frame-tab");
function showFrameSettings(showFrame) {
  document.getElementById("appearance-fields").hidden = showFrame;
  document.getElementById("frame-fields").hidden = !showFrame;
  appearanceTab.setAttribute("aria-pressed", String(!showFrame));
  frameTab.setAttribute("aria-pressed", String(showFrame));
}
appearanceTab.addEventListener("click", () => showFrameSettings(false));
frameTab.addEventListener("click", () => showFrameSettings(true));

function availableFrame(profile, mode) {
  const height = Math.min(window.innerHeight, window.visualViewport?.height || window.innerHeight);
  const width = Math.min(window.innerWidth, window.visualViewport?.width || window.innerWidth);
  const x = Math.min(profile.x, Math.max(0, (width - 240) / 2));
  const y = Math.min(profile.y, Math.max(0, (height - 180) / 2));
  const usableWidth = Math.max(1, width - x * 2);
  const usableHeight = Math.max(1, height - y * 2);
  const designWidth = profile.width || Math.min(mode === "car" ? 1248 : 1216, usableWidth);
  const designHeight = profile.height || usableHeight;
  const scale = Math.min(1, usableWidth / designWidth, usableHeight / designHeight);
  return {
    width: designWidth, height: designHeight, scale,
    displayWidth: designWidth * scale, displayHeight: designHeight * scale,
    viewportWidth: width, viewportHeight: height
  };
}

function fitDashboard() {
  const mode = modeSwitch.getAttribute("aria-checked") === "true" ? "car" : "phone";
  const frame = availableFrame(safeFrames[mode], mode);
  Object.assign(themeBackdrop.style, {
    width: frame.displayWidth + "px", height: frame.displayHeight + "px",
    left: (frame.viewportWidth - frame.displayWidth) / 2 + "px",
    top: (frame.viewportHeight - frame.displayHeight) / 2 + "px",
    right: "auto", bottom: "auto"
  });
  viewportShell.style.width = frame.width + "px";
  viewportShell.dataset.frameLayout = frame.width < 688 ? "compact" : "wide";
  viewportShell.dataset.frameHeight = frame.height < 540 ? "short" : "normal";
  const factor = frame.scale * Math.min(1, Math.max(1, frame.height - 1) / Math.max(1, viewportShell.offsetHeight));
  viewportShell.style.setProperty("--ui-fit", String(factor));
  viewportShell.style.left = (frame.viewportWidth - frame.width * factor) / 2 + "px";
  viewportShell.style.top = (frame.viewportHeight - frame.displayHeight) / 2 + "px";
  for (const dialog of document.querySelectorAll("dialog[open]")) {
    const dialogWidth = dialog === settings ? frame.viewportWidth - 16 : frame.displayWidth - 8;
    const dialogHeight = dialog === settings ? frame.viewportHeight - 16 : frame.displayHeight - 8;
    dialog.style.setProperty("--dialog-width", Math.max(1, Math.min(dialogWidth, dialog === settings ? 512 : 416)) + "px");
    dialog.style.left = frame.viewportWidth / 2 + "px";
    dialog.style.top = frame.viewportHeight / 2 + "px";
    dialog.style.setProperty("--dialog-fit", String(Math.min(1, Math.max(1, dialogHeight) / Math.max(1, dialog.offsetHeight))));
  }
  if (settings.open) refreshFramePreview();
}

function refreshFramePreview() {
  const dimensions = availableFrame(safeFrames[frameMode.value], frameMode.value);
  const design = Math.round(dimensions.width) + " × " + Math.round(dimensions.height) + " px";
  const shown = Math.round(dimensions.displayWidth) + " × " + Math.round(dimensions.displayHeight);
  const label = dimensions.scale < .999 ? design + " · Trên màn hình " + shown : design;
  if (framePreview.textContent !== label) framePreview.textContent = label;
}

function renderFrameFields() {
  const current = safeFrames[frameMode.value];
  framePreset.value = current.preset;
  for (const [key, field] of Object.entries(frameFields)) field.value = current[key] || "";
  refreshFramePreview();
}

function saveFrame(profile) {
  safeFrames[frameMode.value] = boundedFrame(profile);
  try { localStorage.setItem(safeFrameKey, JSON.stringify(safeFrames)); } catch {}
  fitDashboard();
  renderFrameFields();
}

frameMode.addEventListener("change", renderFrameFields);
framePreset.addEventListener("change", () => {
  const preset = framePreset.value;
  const size = framePresets[preset];
  saveFrame(size ? { ...safeFrames[frameMode.value], preset, width: size[0], height: size[1] } :
    { ...safeFrames[frameMode.value], preset });
});
for (const [key, field] of Object.entries(frameFields)) {
  field.addEventListener("change", () => saveFrame({ ...safeFrames[frameMode.value], preset: "custom", [key]: field.value }));
}
document.getElementById("swap-frame").addEventListener("click", () => {
  const current = safeFrames[frameMode.value];
  const frame = availableFrame(current, frameMode.value);
  saveFrame({ ...current, preset: "custom", width: frame.height, height: frame.width });
});
document.getElementById("reset-frame").addEventListener("click", () => saveFrame(blankFrame));
window.addEventListener("mpv7modechange", fitDashboard);
if (window.ResizeObserver) new ResizeObserver(fitDashboard).observe(viewportShell);
if (window.MutationObserver) {
  new MutationObserver(fitDashboard).observe(document.documentElement, {
    subtree: true, childList: true, attributes: true,
    attributeFilter: ["class", "hidden", "open", "data-font", "data-size", "data-style"]
  });
}
window.addEventListener("resize", fitDashboard);
window.visualViewport?.addEventListener("resize", fitDashboard);
document.fonts?.ready.then(fitDashboard);
fitDashboard();
