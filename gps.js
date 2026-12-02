const tracking = document.getElementById("tracking");
const status = document.getElementById("status");
const speed = document.getElementById("speed");
const position = document.getElementById("position");
const accuracy = document.getElementById("accuracy");
const heading = document.getElementById("heading");
const updated = document.getElementById("updated");
const map = document.getElementById("map");

const number = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 });
const clock = new Intl.DateTimeFormat("vi-VN", { timeStyle: "medium" });
let watchId = null;

function stopTracking(message) {
  navigator.geolocation.clearWatch(watchId);
  watchId = null;
  tracking.textContent = "Bật GPS";
  for (const field of [speed, position, accuracy, heading, updated]) {
    field.textContent = "—";
  }
  map.hidden = true;
  map.removeAttribute("href");
  status.textContent = message;
}

function showPosition({ coords, timestamp }) {
  const { latitude, longitude } = coords;
  speed.textContent = Number.isFinite(coords.speed) ? number.format(coords.speed * 3.6) : "—";
  position.textContent = latitude.toFixed(5) + ", " + longitude.toFixed(5);
  accuracy.textContent = "±" + Math.round(coords.accuracy) + " m";
  heading.textContent = Number.isFinite(coords.heading) ? number.format(coords.heading) + "°" : "—";
  updated.textContent = clock.format(timestamp);
  map.href = "https://www.openstreetmap.org/?mlat=" + latitude + "&mlon=" + longitude;
  map.hidden = false;
  status.textContent = "Đang cập nhật vị trí.";
}

function showError(error) {
  if (error.code === 1) {
    stopTracking("Hãy cấp quyền Vị trí cho trang rồi bật GPS lại.");
    return;
  }
  speed.textContent = "—";
  status.textContent = error.code === 3
    ? "Chưa nhận được vị trí. Đang chờ tín hiệu GPS."
    : "Chưa xác định được vị trí. Kiểm tra dịch vụ vị trí trên điện thoại.";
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
    status.textContent = "Đang chờ vị trí từ điện thoại.";
    tracking.textContent = "Tắt GPS";
    watchId = navigator.geolocation.watchPosition(showPosition, showError, {
      enableHighAccuracy: true,
      maximumAge: 0,
      timeout: 15000
    });
  });
}
