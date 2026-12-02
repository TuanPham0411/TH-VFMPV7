const area = document.getElementById("area");
const temperature = document.getElementById("temperature");
const weather = document.getElementById("weather");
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
  weather.dataset.icon = !Number.isFinite(code) ? "" : code === 0 ? "☼" : code <= 48 ? "☁︎" : code < 95 ? "☂︎" : "ϟ";
  area.textContent = location
    ? [...new Set([location.locality || location.city, location.principalSubdivision, location.countryName].filter(Boolean))].join(", ") || "—"
    : "—";
  conditionsStatus.textContent = current && location ? "Theo GPS" : "Chưa đủ dữ liệu khu vực.";
});

window.addEventListener("gpsstop", () => {
  lookup?.abort();
  lastLookup = undefined;
  for (const field of [temperature, weather, area]) field.textContent = "—";
  weather.dataset.icon = "";
  conditionsStatus.textContent = initialConditionsStatus;
});

const phoneMode = document.getElementById("phone-mode");
const carMode = document.getElementById("car-mode");
const modeStorageKey = "mpv7-display-mode";

function chooseDisplayMode(mode) {
  const isCar = mode === "car";
  setGpsMode(mode);
  document.body.classList.toggle("car-mode", isCar);
  phoneMode.setAttribute("aria-pressed", String(!isCar));
  carMode.setAttribute("aria-pressed", String(isCar));
  try {
    localStorage.setItem(modeStorageKey, mode);
  } catch {
    // The controls still work with browser storage disabled.
  }
}

phoneMode.addEventListener("click", () => chooseDisplayMode("phone"));
carMode.addEventListener("click", () => chooseDisplayMode("car"));
try {
  if (localStorage.getItem(modeStorageKey) === "car") chooseDisplayMode("car");
} catch {
  // Use the default mode with browser storage disabled.
}

const dashboardTab = document.getElementById("dashboard-tab");
const youtubeTab = document.getElementById("youtube-tab");
const dashboardView = document.getElementById("dashboard-view");
const mediaView = document.getElementById("media");

function showDashboardTab(showGps) {
  document.body.classList.toggle("media-tab", !showGps);
  dashboardView.hidden = !showGps;
  mediaView.hidden = showGps;
  dashboardTab.toggleAttribute("aria-current", showGps);
  youtubeTab.toggleAttribute("aria-current", !showGps);
}

dashboardTab.addEventListener("click", () => showDashboardTab(true));
youtubeTab.addEventListener("click", () => showDashboardTab(false));

const themeButton = document.getElementById("theme-button");
const themePreference = "mpv7-color-theme";

function applyTheme(theme) {
  const light = theme === "light";
  document.documentElement.dataset.theme = light ? "light" : "dark";
  themeButton.setAttribute("aria-pressed", String(light));
  themeButton.querySelector(".icon").textContent = light ? "☾" : "☼";
  document.querySelector('meta[name="theme-color"]').content = light ? "#eaf3f7" : "#080f1b";
}

themeButton.addEventListener("click", () => {
  const theme = document.documentElement.dataset.theme === "light" ? "dark" : "light";
  applyTheme(theme);
  try {
    localStorage.setItem(themePreference, theme);
  } catch {
    // The theme is still applied when browser storage is unavailable.
  }
});

try {
  applyTheme(localStorage.getItem(themePreference));
} catch {
  applyTheme("dark");
}
