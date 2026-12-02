const roadLimit = document.getElementById("road-limit");
const roadSigns = document.getElementById("road-signs");
const roadStatus = document.getElementById("road-status");
const roadMapToggle = document.getElementById("road-map-toggle");
const roadMapView = document.getElementById("road-map-view");
const weatherView = document.getElementById("weather-view");
const roadMap = document.getElementById("road-map");
const roadName = document.getElementById("road-name");
const roadDetails = document.getElementById("road-details");
const roadInfoFields = Array.from(document.querySelectorAll("#road-info dd:not(#road-area)"));
const roadUpdated = document.getElementById("road-updated");
const speedPanel = document.querySelector(".speed-panel");
const hazards = {
  crossing: ["crosswalk", "Điểm sang đường"],
  traffic_signals: ["signal", "Đèn giao thông"],
  stop: ["stop", "Điểm dừng"],
  give_way: ["yield", "Nhường đường"],
  children: ["yield", "Trẻ em"],
  school_zone: ["yield", "Khu vực trường học"],
  curve: ["yield", "Đường cong"],
  roadworks: ["works", "Công trường"],
  bump: ["hump", "Gờ giảm tốc"],
  hump: ["hump", "Gờ giảm tốc"],
  table: ["hump", "Gờ giảm tốc"],
  mini_roundabout: ["roundabout", "Vòng xuyến"],
  roundabout: ["roundabout", "Vòng xuyến"],
  level_crossing: ["rail", "Giao cắt đường sắt"],
  gate: ["yield", "Cổng chắn"],
  lift_gate: ["yield", "Rào chắn"],
  toll_booth: ["map", "Trạm thu phí"],
  construction: ["works", "Đường đang thi công"],
  speed_camera: ["camera", "Camera tốc độ"],
  traffic_camera: ["camera", "Camera giao thông"]
};
let roadData = null;
let roadRequest;
let roadAttempt = 0;
let latestRoadFix;

function project(point, center) {
  return {
    x: (point.lon - center.longitude) * 111195 * Math.cos(center.latitude * Math.PI / 180),
    y: (point.lat - center.latitude) * 111195
  };
}

function matchSegment(a, b, fix) {
  const first = project(a, fix);
  const second = project(b, fix);
  const x = second.x - first.x;
  const y = second.y - first.y;
  const length = x * x + y * y;
  if (!length) return { distance: Infinity };
  const fraction = Math.max(0, Math.min(1, -(first.x * x + first.y * y) / length));
  const distance = Math.hypot(first.x + fraction * x, first.y + fraction * y);
  const bearing = Math.atan2(x, y) * 180 / Math.PI;
  const headingKnown = Number.isFinite(fix.heading) && fix.speed > 2;
  const angle = headingKnown ? Math.abs(((fix.heading - bearing + 540) % 360) - 180) : null;
  return { distance, angle };
}

function findRoad(ways, fix) {
  if (fix.accuracy > 20) return null;
  const maxDistance = Math.max(9, Math.min(18, fix.accuracy + 5));
  const candidates = [];
  for (const way of ways) {
    let nearest = { distance: Infinity };
    for (let i = 1; i < way.geometry.length; i++) {
      const segment = matchSegment(way.geometry[i - 1], way.geometry[i], fix);
      if (segment.angle !== null && (way.tags.oneway === "yes" ? segment.angle > 50 :
        way.tags.oneway === "-1" ? segment.angle < 130 : segment.angle > 50 && segment.angle < 130)) continue;
      if (segment.distance < nearest.distance) nearest = segment;
    }
    if (nearest.distance > maxDistance) continue;
    const { maxspeed, "maxspeed:forward": forward, "maxspeed:backward": backward } = way.tags;
    const value = way.tags["maxspeed:conditional"] ? null : nearest.angle === null
      ? (forward || backward ? (forward === backward ? forward : undefined) : maxspeed)
      : ((nearest.angle < 90 ? forward : backward) || maxspeed);
    const valid = /^\d{1,3}$/.test(value || "") && Number(value) >= 5 && Number(value) <= 150;
    candidates.push({ distance: nearest.distance, limit: valid ? Number(value) : null, name: way.tags.name || way.tags.ref, tags: way.tags });
  }
  candidates.sort((a, b) => a.distance - b.distance);
  const closest = candidates[0];
  if (!closest) return null;
  const alternatives = candidates.filter((item) => item.distance - closest.distance < Math.max(8, fix.accuracy));
  return {
    ...closest,
    limit: alternatives.some((item) => item.limit !== closest.limit) ? null : closest.limit,
    name: alternatives.some((item) => item.name !== closest.name) ? null : closest.name,
    tags: alternatives.every((item) => item === closest) ? closest.tags : null
  };
}

function renderRoad(fix) {
  const nearby = roadData && Date.now() - roadData.time < 300000 && distanceMeters(roadData.center, fix) < roadData.radius;
  const match = nearby ? findRoad(roadData.ways.filter((way) => way.tags.highway !== "construction"), fix) : null;
  const limit = match?.limit ?? null;
  roadLimit.textContent = limit ?? "—";
  roadLimit.dataset.empty = String(limit === null);
  const over = limit !== null && Number.isFinite(fix.speed) && fix.speed * 3.6 > limit + 3;
  roadStatus.textContent = over ? "! Vượt mức OSM" : limit ? "Tối đa · km/h" : "Tối đa · chưa rõ";
  speedPanel.classList.toggle("over-limit", over);
  roadSigns.replaceChildren();
  const closest = nearby && fix.accuracy <= 30 ? nearbyAlerts(roadData, fix) : [];
  renderRoadInfo(match, closest);
  if (!roadMapView.hidden) renderRoadMap(fix, nearby ? roadData : null, match, closest);
  for (const { icon, distance } of closest.slice(0, 2)) {
    const chip = document.createElement("span");
    chip.className = "road-sign";
    chip.title = icon[1] + " gần vị trí hiện tại";
    chip.setAttribute("aria-label", chip.title + ", " + Math.ceil(distance / 10) * 10 + " mét");
    const art = document.createElement("span");
    art.className = "art-icon art-" + icon[0];
    art.setAttribute("aria-hidden", "true");
    chip.append(art, document.createTextNode(Math.ceil(distance / 10) * 10 + " m"));
    roadSigns.append(chip);
  }
}

function roadAlert(tags) {
  if (tags.man_made === "surveillance" && tags["surveillance:zone"] === "traffic" &&
      tags["surveillance:type"] === "camera") return hazards.traffic_camera;
  if (tags.level_crossing) return hazards.level_crossing;
  const named = hazards[tags.hazard] || hazards[tags.traffic_calming] || hazards[tags.highway] ||
    hazards[tags.traffic_sign] || hazards[tags.junction] || hazards[tags.barrier];
  if (named) return named;
  const code = tags.traffic_sign?.split(";")[0].trim();
  return code ? ["yield", "Biển " + code] : null;
}

function parkingFor(tags, side) {
  const prefix = "parking:" + side + ":restriction";
  const legacy = "parking:condition:" + side;
  if (tags[prefix + ":conditional"] || tags[legacy + ":conditional"]) return "Theo điều kiện";
  const value = tags[prefix] || tags[legacy];
  if (value === "no_stopping") return "Cấm dừng/đỗ";
  if (value === "no_parking") return "Cấm đỗ";
  return "";
}

function parkingStatus(tags) {
  if (!tags) return "Chưa rõ";
  const left = parkingFor(tags, "left");
  const right = parkingFor(tags, "right");
  const both = parkingFor(tags, "both");
  if (!left && !right) return both || "Chưa rõ";
  return left === right ? left : [(left || both) && "Trái: " + (left || both), (right || both) && "Phải: " + (right || both)].filter(Boolean).join(" · ");
}

function renderRoadInfo(match, alerts = []) {
  const tags = match?.tags;
  const oneWay = tags?.oneway;
  const direction = !tags || tags["oneway:conditional"] ? "Chưa rõ" :
    ["yes", "1", "true", "-1"].includes(oneWay) || (!oneWay && tags.junction === "roundabout") ? "Một chiều" :
      ["no", "0", "false"].includes(oneWay) ? "Hai chiều" : "Chưa rõ";
  const lanes = /^\d{1,2}$/.test(tags?.lanes || "") ? " · " + tags.lanes + " làn" : "";
  const minimum = /^\d{1,3}$/.test(tags?.minspeed || "") ? tags.minspeed + " km/h" : "Chưa rõ";
  const camera = alerts.find(({ icon }) => icon[0] === "camera");
  const info = [
    match?.name || "Chưa rõ",
    minimum,
    direction + lanes,
    parkingStatus(tags),
    camera ? "Đã ghi nhận · " + Math.ceil(camera.distance / 10) * 10 + " m" : "Chưa ghi nhận"
  ];
  for (const [index, field] of roadInfoFields.entries()) {
    if (field.textContent !== info[index]) field.textContent = info[index];
  }
}

function nearbyAlerts(data, fix) {
  const points = data.nodes.map((node) => ({ location: node, icon: roadAlert(node.tags) }));
  for (const way of data.ways) {
    const icon = roadAlert(way.tags);
    if (!icon) continue;
    const location = way.geometry.reduce((closest, point) =>
      distanceMeters(fix, { latitude: point.lat, longitude: point.lon }) <
      distanceMeters(fix, { latitude: closest.lat, longitude: closest.lon }) ? point : closest
    );
    points.push({ location, icon });
  }
  return points.filter((item) => item.icon).map((item) => ({
    ...item, distance: distanceMeters(fix, { latitude: item.location.lat, longitude: item.location.lon })
  })).filter((item) => item.distance <= 210).sort((a, b) => a.distance - b.distance);
}

function renderRoadMap(fix, data, match, alerts = []) {
  const context = roadMap.getContext("2d");
  if (!context) return;
  const { width, height } = roadMap;
  context.clearRect(0, 0, width, height);
  roadName.textContent = !fix ? "Chờ GPS" : match?.name || (data ? "Đường quanh bạn" : "Đang chờ dữ liệu đường");
  roadDetails.textContent = alerts.slice(0, 3).map(({ icon, distance }) =>
    icon[1] + " · " + Math.ceil(distance / 10) * 10 + " m"
  ).join("  /  ");
  roadUpdated.textContent = data ? (data.cached ? "Bản lưu · " : "Cập nhật ") +
    new Intl.DateTimeFormat("vi-VN", { timeStyle: "short" }).format(data.time) : "";
  roadUpdated.title = data?.sourceUpdatedAt ? "Mốc dữ liệu nguồn: " + data.sourceUpdatedAt : "";
  if (!fix) return;
  const scheme = getComputedStyle(document.documentElement);
  const mapPoint = (point) => {
    const { x, y } = project(point, fix);
    return [width / 2 + x * .68, height / 2 - y * .68];
  };
  context.lineCap = "round";
  context.lineJoin = "round";
  for (const way of data?.ways || []) {
    const larger = /^(motorway|trunk|primary|secondary)/.test(way.tags.highway || "");
    context.lineWidth = larger ? 4 : 2;
    context.strokeStyle = way.tags.highway === "construction" ? "#ca9d48" :
      larger ? scheme.getPropertyValue("--muted").trim() : scheme.getPropertyValue("--edge").trim();
    context.beginPath();
    for (const [index, point] of way.geometry.entries()) {
      const [x, y] = mapPoint(point);
      if (index === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    }
    context.stroke();
  }
  context.fillStyle = "#e3a343";
  for (const item of alerts.slice(0, 10)) {
    const [x, y] = mapPoint(item.location);
    context.beginPath();
    context.arc(x, y, 4, 0, Math.PI * 2);
    context.fill();
  }
  context.fillStyle = scheme.getPropertyValue("--accent").trim();
  context.strokeStyle = scheme.getPropertyValue("--surface").trim();
  context.lineWidth = 2;
  context.beginPath();
  context.arc(width / 2, height / 2, 6, 0, Math.PI * 2);
  context.fill();
  context.stroke();
}

roadMapToggle.addEventListener("click", () => {
  const show = roadMapView.hidden;
  roadMapView.hidden = !show;
  weatherView.hidden = show;
  roadMapToggle.setAttribute("aria-pressed", String(show));
  roadMapToggle.setAttribute("aria-label", show ? "Hiện thời tiết" : "Hiện bản đồ đường bộ");
  if (show) {
    if (latestRoadFix) renderRoad(latestRoadFix);
    else renderRoadMap();
  }
});

window.addEventListener("gpsfix", async ({ detail: fix }) => {
  latestRoadFix = fix;
  renderRoad(fix);
  const time = Date.now();
  if (fix.accuracy > 40 || (roadData && distanceMeters(roadData.center, fix) < Math.min(185, roadData.radius - 25) && time - roadData.time < 120000) ||
      roadRequest || time - roadAttempt < 12000) return;
  roadAttempt = time;
  const request = new AbortController();
  roadRequest = request;
  const timeout = setTimeout(() => request.abort(), 17500);
  const query = new URLSearchParams({ lat: fix.latitude.toFixed(3), lon: fix.longitude.toFixed(3) });
  try {
    const result = await fetch("/api/roads?" + query, { signal: request.signal });
    if (!result.ok) return;
    const { elements, center, radius, fetchedAt, sourceUpdatedAt, cached } = await result.json();
    if (request.signal.aborted || roadRequest !== request) return;
    roadData = { center, radius: radius || 375, time: fetchedAt, sourceUpdatedAt, cached,
      ways: elements.filter((item) => item.type === "way" && item.geometry && item.tags),
      nodes: elements.filter((item) => item.type === "node" && item.tags) };
    if (latestRoadFix) renderRoad(latestRoadFix);
  } catch {
    // Keep a nearby cached result until the next lookup.
  } finally {
    clearTimeout(timeout);
    if (roadRequest === request) roadRequest = undefined;
  }
});

function clearRoad() {
  roadRequest?.abort();
  roadRequest = undefined;
  latestRoadFix = undefined;
  roadLimit.textContent = "—";
  roadLimit.dataset.empty = "true";
  roadStatus.textContent = "Tối đa · chưa rõ";
  roadSigns.replaceChildren();
  speedPanel.classList.remove("over-limit");
  renderRoadInfo(null);
  if (!roadMapView.hidden) renderRoadMap();
}
window.addEventListener("gpsstop", clearRoad);
window.addEventListener("gpsstale", clearRoad);
