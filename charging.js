const findCharging = document.getElementById("find-charging");
const chargingStatus = document.getElementById("charging-status");
const chargingResult = document.getElementById("charging-result");
const stationTitle = document.getElementById("station-title");
const stationDistance = document.getElementById("station-distance");
const stationData = document.getElementById("station-data");
const stationDirections = document.getElementById("station-directions");
const stationIndex = document.getElementById("station-index");
const stationBack = document.getElementById("station-back");
const stationNext = document.getElementById("station-next");
let chargingFix;
let stationList = [];
let currentStation = 0;

window.addEventListener("gpsfix", ({ detail }) => { chargingFix = detail; });
function clearChargingFix() { chargingFix = undefined; }
window.addEventListener("gpsstop", clearChargingFix);
window.addEventListener("gpsstale", clearChargingFix);

function showStation() {
  const entry = stationList[currentStation];
  chargingResult.hidden = !entry;
  if (!entry) return;
  stationTitle.textContent = entry.name || entry.operator || entry.brand || "Trạm VinFast / V-GREEN";
  stationDistance.textContent = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 }).format(entry.distance / 1000) + " km";
  stationIndex.textContent = (currentStation + 1) + " / " + stationList.length;
  stationBack.disabled = currentStation === 0;
  stationNext.disabled = currentStation === stationList.length - 1;
  stationDirections.href = "https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=" +
    encodeURIComponent(entry.latitude + "," + entry.longitude);
  const address = entry["addr:full"] || [entry["addr:housenumber"], entry["addr:street"], entry["addr:city"]].filter(Boolean).join(" ");
  const fields = [
    ["Địa chỉ", address], ["Đơn vị", entry.operator || entry.brand], ["Giờ mở cửa", entry.opening_hours],
    ["Số vị trí sạc", entry.capacity], ["Công suất", entry["charging_station:output"]],
    ["Đầu sạc", entry.sockets?.join(", ")], ["Phí sạc", entry.charge || (entry.fee === "yes" ? "Có phí" : entry.fee === "no" ? "Miễn phí" : null)]
  ];
  clearGuidance();
  stationData.replaceChildren();
  for (const [label, value] of fields.filter(([, value], index) => value || index < 3)) {
    const card = document.createElement("div");
    card.className = "metric";
    const title = document.createElement("dt");
    const content = document.createElement("dd");
    title.textContent = label;
    content.textContent = value || "Chưa rõ";
    card.append(title, content);
    stationData.append(card);
  }
}
stationBack.addEventListener("click", () => {
  if (currentStation > 0) currentStation--;
  showStation();
});
stationNext.addEventListener("click", () => {
  if (currentStation < stationList.length - 1) currentStation++;
  showStation();
});
findCharging.addEventListener("click", async () => {
  const fix = chargingFix;
  if (!fix || fix.accuracy > 1000) {
    const gpsButton = document.getElementById("tracking");
    if (gpsButton.disabled) {
      chargingStatus.textContent = "Trình duyệt chưa hỗ trợ GPS hoặc cần mở trang qua HTTPS.";
      return;
    }
    chargingStatus.textContent = "Đang chờ GPS chính xác hơn. Cấp quyền vị trí, sau đó bấm Tìm gần đây.";
    if (gpsButton.textContent.trim() === "Bật GPS") gpsButton.click();
    return;
  }
  findCharging.disabled = true;
  chargingResult.hidden = true;
  chargingStatus.textContent = "Đang tìm trong bán kính 15 km…";
  try {
    const query = new URLSearchParams({ lat: fix.latitude.toFixed(3), lon: fix.longitude.toFixed(3) });
    const result = await getJson("/api/charging?" + query, { signal: AbortSignal.timeout(25000) });
    stationList = result.stations.map((station) => ({ ...station, distance: distanceMeters(fix, station) }))
      .filter((station) => station.distance <= result.radiusKm * 1000)
      .sort((a, b) => a.distance - b.distance).slice(0, 10);
    currentStation = 0;
    chargingStatus.textContent = stationList.length
      ? "Khoảng cách đường chim bay · " + (result.cached ? "Bản lưu " : "Cập nhật ") +
        new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short" }).format(result.fetchedAt)
      : "Chưa tìm thấy trạm VinFast / V-GREEN được ghi nhận trong 15 km.";
    showStation();
  } catch (error) {
    chargingStatus.textContent = error.name === "TimeoutError" ? "Nguồn trạm sạc mất nhiều thời gian. Hãy thử lại." : error.message;
  } finally {
    findCharging.disabled = false;
  }
});

const chargingMap = document.getElementById("charging-map");
const chargingTiles = document.getElementById("charging-tiles");
const chargingCanvas = document.getElementById("charging-route");
const guidance = document.getElementById("charging-guidance");
const chargingTurn = document.getElementById("charging-turn");
const turnIcon = document.getElementById("charging-turn-icon");
const chargingTrip = document.getElementById("charging-trip");
const chargingAlert = document.getElementById("charging-alert");
const startGuidance = document.getElementById("start-guidance");
const chargingFollow = document.getElementById("charging-follow");
let routeState;
let routeRequest;
let lastReroute = 0;
let zoomDelta = 0;
let followRoute = false;
let voiceEnabled = false;
let announcedTurn = "";
const voiceGuidance = document.getElementById("voice-guidance");
voiceGuidance.hidden = !("speechSynthesis" in window && "SpeechSynthesisUtterance" in window);
voiceGuidance.addEventListener("click", () => {
  voiceEnabled = !voiceEnabled;
  voiceGuidance.setAttribute("aria-pressed", String(voiceEnabled));
  if (voiceEnabled) updateGuidance(chargingFix);
  else cancelDashboardSpeech("guidance");
});

function mercator([lon, lat], zoom) {
  const size = 256 * 2 ** zoom;
  const sin = Math.sin(Math.max(-85, Math.min(85, lat)) * Math.PI / 180);
  return [(lon + 180) / 360 * size, (.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size];
}
const lonLat = (point) => [point.longitude, point.latitude];

function renderChargingMap() {
  const width = chargingMap.clientWidth;
  const height = chargingMap.clientHeight;
  if (!width || !height) return;
  const destination = stationList[currentStation];
  const points = routeState?.path || [chargingFix && lonLat(chargingFix), destination && lonLat(destination)].filter(Boolean);
  if (!points.length) return;
  const mapPoints = followRoute && chargingFix ? [lonLat(chargingFix)] : points;
  const bounds = mapPoints.reduce((box, [lon, lat]) => [
    Math.min(box[0], lon), Math.min(box[1], lat), Math.max(box[2], lon), Math.max(box[3], lat)
  ], [Infinity, Infinity, -Infinity, -Infinity]);
  const center = [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2];
  let zoom = followRoute || points.length === 1 ? 16 : 17;
  while (!followRoute && zoom > 9) {
    const a = mercator(bounds.slice(0, 2), zoom);
    const b = mercator(bounds.slice(2), zoom);
    if (Math.abs(a[0] - b[0]) < width * .7 && Math.abs(a[1] - b[1]) < height * .65) break;
    zoom--;
  }
  zoom = Math.min(19, Math.max(9, zoom + zoomDelta));
  const [x, y] = mercator(center, zoom);
  const left = x - width / 2;
  const top = y - height / 2;
  const maxTile = 2 ** zoom;
  const used = new Set();
  for (let tx = Math.floor(left / 256); tx <= Math.floor((left + width) / 256); tx++) {
    for (let ty = Math.floor(top / 256); ty <= Math.floor((top + height) / 256); ty++) {
      if (ty < 0 || ty >= maxTile) continue;
      const key = zoom + "/" + ((tx % maxTile + maxTile) % maxTile) + "/" + ty;
      used.add(key);
      let image = chargingTiles.querySelector('[data-tile="' + key + '"]');
      if (!image) {
        image = document.createElement("img");
        image.alt = "";
        image.dataset.tile = key;
        image.src = "https://tile.openstreetmap.org/" + key + ".png";
        chargingTiles.append(image);
      }
      image.style.transform = "translate(" + (tx * 256 - left) + "px," + (ty * 256 - top) + "px)";
    }
  }
  for (const item of chargingTiles.children) {
    if (!used.has(item.dataset.tile)) item.remove();
  }
  if (chargingCanvas.width !== width) chargingCanvas.width = width;
  if (chargingCanvas.height !== height) chargingCanvas.height = height;
  const context = chargingCanvas.getContext("2d");
  context.clearRect(0, 0, width, height);
  const screenPoint = (point) => mercator(point, zoom).map((value, index) => value - (index ? top : left));
  if (routeState) {
    context.beginPath();
    routeState.path.forEach((point, index) => {
      const [px, py] = screenPoint(point);
      if (index) context.lineTo(px, py);
      else context.moveTo(px, py);
    });
    context.lineCap = context.lineJoin = "round";
    context.strokeStyle = "#fff";
    context.lineWidth = 9;
    context.stroke();
    context.strokeStyle = "#1976dc";
    context.lineWidth = 5;
    context.stroke();
  }
  function marker(point, color, size) {
    const [px, py] = screenPoint(point);
    context.beginPath();
    context.arc(px, py, size, 0, 2 * Math.PI);
    context.fillStyle = color;
    context.fill();
    context.lineWidth = 2;
    context.strokeStyle = "#fff";
    context.stroke();
  }
  if (destination) marker(lonLat(destination), "#168864", 8);
  if (chargingFix) marker(lonLat(chargingFix), "#1767df", 6);
}

const routeActions = {
  left: ["←", "Rẽ trái"], right: ["→", "Rẽ phải"], "slight left": ["↖", "Chếch trái"],
  "slight right": ["↗", "Chếch phải"], "sharp left": ["←", "Rẽ gấp trái"],
  "sharp right": ["→", "Rẽ gấp phải"], uturn: ["↶", "Quay đầu"], straight: ["↑", "Đi thẳng"]
};
function routeInstruction(step) {
  if (step.type === "arrive") return ["●", "Đến trạm sạc"];
  if (["roundabout", "rotary"].includes(step.type)) return ["⟳", "Vào vòng xuyến" + (step.exit ? ", ra lối " + step.exit : "")];
  if (step.type === "depart") return ["↑", "Bắt đầu đi"];
  return routeActions[step.modifier] || ["↑", "Tiếp tục"];
}
const metersLabel = (distance) => distance >= 1000 ? (distance / 1000).toFixed(1) + " km" : Math.round(distance / 10) * 10 + " m";

function clearGuidance() {
  routeRequest?.abort();
  routeRequest = undefined;
  routeState = undefined;
  announcedTurn = "";
  if (voiceEnabled) cancelDashboardSpeech("guidance");
  followRoute = false;
  chargingFollow.setAttribute("aria-pressed", "false");
  guidance.hidden = chargingAlert.hidden = true;
  startGuidance.disabled = false;
  renderChargingMap();
}

function updateGuidance(fix) {
  if (!routeState || !fix || fix.accuracy > 60) return;
  const state = routeState;
  let closest = Infinity;
  let progress = 0;
  for (let i = 1; i < state.path.length; i++) {
    const [lonA, latA] = state.path[i - 1];
    const [lonB, latB] = state.path[i];
    const a = project({ lat: latA, lon: lonA }, fix);
    const b = project({ lat: latB, lon: lonB }, fix);
    const x = b.x - a.x;
    const y = b.y - a.y;
    const length = x * x + y * y;
    const t = length ? Math.min(1, Math.max(0, -(a.x * x + a.y * y) / length)) : 0;
    const distance = Math.hypot(a.x + x * t, a.y + y * t);
    if (distance < closest) {
      closest = distance;
      progress = state.distances[i - 1] + (state.distances[i] - state.distances[i - 1]) * t;
    }
  }
  if (closest > 100) {
    chargingAlert.hidden = false;
    chargingAlert.textContent = "Bạn đang lệch tuyến · Đang kiểm tra đường mới";
    if (!routeRequest && Date.now() - lastReroute > 30000) loadGuidance();
    return;
  }
  const alerts = roadData && Date.now() - roadData.time < 300000 && distanceMeters(roadData.center, fix) < roadData.radius
    ? nearbyAlerts(roadData, fix) : [];
  chargingAlert.hidden = !alerts.length;
  chargingAlert.textContent = alerts.length ? "Gần bạn: " + alerts[0].icon[1] + " · " + metersLabel(alerts[0].distance) : "";
  const fraction = Math.min(1, progress / (state.distances.at(-1) || 1));
  const travelled = fraction * state.distance;
  const remaining = Math.max(0, state.distance - travelled);
  const step = state.steps.find((item) => item.at > travelled + 12) || state.steps.at(-1);
  if (!step) return;
  const [symbol, instruction] = routeInstruction(step);
  const distanceToStep = Math.max(0, step.at - travelled);
  const voiceCue = step.at + ":" + (distanceToStep <= 45 ? "now" : "soon");
  if (voiceEnabled && distanceToStep <= 250 && announcedTurn !== voiceCue) {
    const message = (distanceToStep > 45 ? "Sau " + metersLabel(distanceToStep) + ", " : "") + instruction;
    if (speakDashboardText("guidance", message)) announcedTurn = voiceCue;
  }
  turnIcon.className = "art-icon " + (symbol === "●" ? "art-map" : symbol === "⟳" ? "art-roundabout" : "art-direction");
  const turnAngles = { "←": -135, "→": 45, "↖": -90, "↗": 0, "↶": 135 };
  turnIcon.style.setProperty("--turn-rotation", (turnAngles[symbol] ?? -45) + "deg");
  chargingTurn.textContent = remaining < 25 ? "Đã đến gần trạm sạc" :
    metersLabel(distanceToStep) + " · " + instruction + (step.name ? " · " + step.name : "");
  chargingTrip.textContent = "Còn " + metersLabel(remaining) + " · khoảng " + Math.ceil(state.duration * (1 - fraction) / 60) + " phút";
}

async function loadGuidance() {
  const destination = stationList[currentStation];
  const fix = chargingFix;
  if (!destination || !fix || fix.accuracy > 60 || routeRequest) {
    if (!routeRequest) chargingStatus.textContent = "Cần GPS chính xác hơn để bắt đầu dẫn đường.";
    return;
  }
  const request = new AbortController();
  routeRequest = request;
  lastReroute = Date.now();
  startGuidance.disabled = true;
  chargingStatus.textContent = "Đang tính tuyến đường…";
  const point = (place) => lonLat(place).map((value) => value.toFixed(6)).join(",");
  const query = new URLSearchParams({ from: point(fix), to: point(destination) });
  try {
    const route = await getJson("/api/charging-route?" + query, { signal: request.signal });
    if (routeRequest !== request) return;
    const distances = [0];
    for (let i = 1; i < route.path.length; i++) {
      const [a, b] = route.path.slice(i - 1, i + 1);
      distances.push(distances.at(-1) + distanceMeters({ latitude: a[1], longitude: a[0] }, { latitude: b[1], longitude: b[0] }));
    }
    let at = 0;
    routeState = { ...route, distances, steps: route.steps.map((step) => {
      const next = { ...step, at };
      at += step.distance;
      return next;
    }) };
    followRoute = true;
    zoomDelta = 0;
    chargingFollow.setAttribute("aria-pressed", "true");
    guidance.hidden = false;
    chargingStatus.textContent = "Đang dẫn tới " + stationTitle.textContent;
    updateGuidance(chargingFix);
    renderChargingMap();
  } catch (error) {
    if (routeRequest !== request) return;
    chargingStatus.textContent = error.message;
    chargingAlert.hidden = true;
  } finally {
    if (routeRequest === request) {
      routeRequest = undefined;
      startGuidance.disabled = false;
    }
  }
}
startGuidance.addEventListener("click", loadGuidance);
document.getElementById("stop-guidance").addEventListener("click", () => {
  clearGuidance();
  chargingStatus.textContent = "Đã dừng dẫn đường.";
});
document.getElementById("charging-zoom-in").addEventListener("click", () => {
  zoomDelta = Math.min(8, zoomDelta + 1);
  renderChargingMap();
});
document.getElementById("charging-zoom-out").addEventListener("click", () => {
  zoomDelta = Math.max(-8, zoomDelta - 1);
  renderChargingMap();
});
chargingFollow.addEventListener("click", () => {
  followRoute = !followRoute;
  chargingFollow.setAttribute("aria-pressed", String(followRoute));
  zoomDelta = 0;
  renderChargingMap();
});
window.addEventListener("gpsfix", ({ detail }) => {
  if (chargingView.hidden) return;
  updateGuidance(detail);
  renderChargingMap();
});
window.addEventListener("gpsstale", () => {
  if (!routeState) return;
  chargingTurn.textContent = "Mất tín hiệu GPS · Đang chờ cập nhật";
});
if (window.ResizeObserver) new ResizeObserver(renderChargingMap).observe(chargingMap);

window.addEventListener("mpv7tabchange", ({ detail }) => {
  if (detail.tab !== "charging") cancelDashboardSpeech("guidance");
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) cancelDashboardSpeech("guidance");
});
