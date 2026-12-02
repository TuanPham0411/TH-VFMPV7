const tracking = document.getElementById("tracking");
const status = document.getElementById("status");
const speed = document.getElementById("speed");
const speedSource = document.getElementById("speed-source");
const position = document.getElementById("position");
const accuracy = document.getElementById("accuracy");
const heading = document.getElementById("heading");
const updated = document.getElementById("updated");
const map = document.getElementById("map");

const number = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 });
const clock = new Intl.DateTimeFormat("vi-VN", { timeStyle: "medium" });
const gpsTimeout = 15000;
let watchId = null;
let expiryTimer;
let speedAnchor = null;
let previousCarSpeed = null;
let gpsMode = "phone";

function setGpsMode(mode) {
  if (mode === gpsMode) return;
  gpsMode = mode;
  speedAnchor = null;
  previousCarSpeed = null;
  speed.textContent = "—";
  speedSource.textContent = "Chưa có dữ liệu tốc độ";
}

function filterCarSpeed(value, timestamp, isMeasured) {
  if (value === null) {
    previousCarSpeed = null;
    return null;
  }

  const prior = previousCarSpeed;
  const elapsed = prior ? (timestamp - prior.timestamp) / 1000 : 0;
  // Smooth small changes only. Apply stops, starts and large changes immediately.
  const canSmooth = prior && prior.isMeasured === isMeasured && elapsed > 0 &&
    elapsed <= 3 && value > 0 && prior.value > 0 && Math.abs(value - prior.value) < 3;
  const displayed = canSmooth ? value + (prior.value - value) * Math.exp(-elapsed / 0.65) : value;
  previousCarSpeed = { value: displayed, timestamp, isMeasured };
  return displayed;
}

function distanceMeters(from, to) {
  const radians = Math.PI / 180;
  const latitude = (to.latitude - from.latitude) * radians;
  const longitude = (to.longitude - from.longitude) * radians;
  const arc = Math.sin(latitude / 2) ** 2 + Math.sin(longitude / 2) ** 2 *
    Math.cos(from.latitude * radians) * Math.cos(to.latitude * radians);
  return 12742000 * Math.asin(Math.sqrt(Math.min(1, arc)));
}

function estimateSpeed(fix) {
  if (fix.coords.accuracy > 25) {
    speedAnchor = null;
    return null;
  }
  if (!speedAnchor) {
    speedAnchor = fix;
    return null;
  }

  const seconds = (fix.timestamp - speedAnchor.timestamp) / 1000;
  if (seconds < 1) return null;
  const distance = distanceMeters(speedAnchor.coords, fix.coords);
  const uncertainty = Math.hypot(speedAnchor.coords.accuracy, fix.coords.accuracy);
  if (seconds > 8) {
    speedAnchor = fix;
    return null;
  }
  if (distance <= uncertainty) return null;

  speedAnchor = fix;
  return distance / seconds;
}

function clearPosition() {
  clearTimeout(expiryTimer);
  speedAnchor = null;
  previousCarSpeed = null;
  for (const field of [speed, position, accuracy, heading, updated]) field.textContent = "—";
  speedSource.textContent = "Chưa có dữ liệu tốc độ";
  map.hidden = true;
  map.removeAttribute("href");
  window.dispatchEvent(new Event("gpsstale"));
}

function stopTracking(message) {
  navigator.geolocation.clearWatch(watchId);
  watchId = null;
  tracking.textContent = "Bật GPS";
  clearPosition();
  window.dispatchEvent(new Event("gpsstop"));
  status.textContent = message;
}

function showPosition(fix) {
  const { coords, timestamp } = fix;
  const { latitude, longitude } = coords;
  const hasNativeSpeed = Number.isFinite(coords.speed) && coords.speed >= 0;
  const rawSpeed = hasNativeSpeed ? coords.speed : estimateSpeed(fix);
  const isCar = gpsMode === "car";
  const metersPerSecond = isCar ? filterCarSpeed(rawSpeed, timestamp, hasNativeSpeed) : rawSpeed;
  if (hasNativeSpeed) speedAnchor = coords.accuracy <= 25 ? fix : null;
  speed.textContent = metersPerSecond === null ? "—" : number.format(metersPerSecond * 3.6);
  speedSource.textContent = hasNativeSpeed ? (isCar ? "GPS xe · Lọc dao động nhẹ" : "Tốc độ đo trực tiếp") :
    metersPerSecond === null ? "Đang chờ dữ liệu tốc độ đủ tin cậy" : "Ước tính từ vị trí GPS";
  position.textContent = latitude.toFixed(5) + ", " + longitude.toFixed(5);
  accuracy.textContent = "±" + Math.round(coords.accuracy) + " m";
  heading.textContent = Number.isFinite(coords.heading) ? number.format(coords.heading) + "°" : "—";
  updated.textContent = clock.format(timestamp);
  map.href = "https://www.openstreetmap.org/?mlat=" + latitude + "&mlon=" + longitude;
  map.hidden = false;
  status.textContent = "Đang cập nhật vị trí.";
  clearTimeout(expiryTimer);
  expiryTimer = setTimeout(() => {
    clearPosition();
    status.textContent = "Tín hiệu GPS đã gián đoạn. Đang chờ vị trí mới.";
  }, gpsTimeout);
  window.dispatchEvent(new CustomEvent("gpsfix", { detail: coords }));
}

function showError(error) {
  if (error.code === 1) {
    stopTracking("Hãy cấp quyền Vị trí cho trang rồi bật GPS lại.");
    return;
  }
  clearPosition();
  status.textContent = error.code === 3
    ? "Chưa nhận được vị trí. Đang chờ tín hiệu GPS."
    : "Chưa xác định được vị trí. Kiểm tra dịch vụ vị trí trên thiết bị.";
}

if (!window.isSecureContext || !navigator.geolocation) {
  tracking.disabled = true;
  status.textContent = !window.isSecureContext
    ? "Hãy mở trang qua HTTPS để dùng GPS."
    : "Trình duyệt này không hỗ trợ định vị.";
} else {
  tracking.addEventListener("click", () => {
    if (watchId !== null) {
      stopTracking("Đã tắt GPS.");
      return;
    }
    status.textContent = gpsMode === "car"
      ? "Đang chờ vị trí từ trình duyệt trên xe."
      : "Đang chờ vị trí từ thiết bị.";
    tracking.textContent = "Tắt GPS";
    watchId = navigator.geolocation.watchPosition(showPosition, showError, {
      enableHighAccuracy: true,
      maximumAge: 0,
      timeout: gpsTimeout
    });
  });
}
