const roadLimit = document.getElementById("road-limit");
const roadSigns = document.getElementById("road-signs");
const roadStatus = document.getElementById("road-status");
const speedPanel = document.querySelector(".speed-panel");
const hazards = {
  crossing: ["⤫", "Điểm sang đường"],
  traffic_signals: ["⋮", "Đèn giao thông"],
  stop: ["⛔", "Điểm dừng"],
  give_way: ["▽", "Nhường đường"],
  children: ["!", "Trẻ em"],
  school_zone: ["!", "Khu vực trường học"],
  curve: ["↱", "Đường cong"],
  roadworks: ["⚒", "Công trường"],
  bump: ["∩", "Gờ giảm tốc"]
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

function findRoadLimit(ways, fix) {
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
    const value = nearest.angle === null
      ? (forward || backward ? (forward === backward ? forward : undefined) : maxspeed)
      : ((nearest.angle < 90 ? forward : backward) || maxspeed);
    const valid = /^\d{1,3}$/.test(value || "") && Number(value) >= 5 && Number(value) <= 150;
    candidates.push({ distance: nearest.distance, limit: valid ? Number(value) : null });
  }
  candidates.sort((a, b) => a.distance - b.distance);
  const closest = candidates[0];
  if (!closest || candidates.some((item) => item.distance - closest.distance < Math.max(8, fix.accuracy) &&
      item.limit !== closest.limit)) return null;
  return closest.limit;
}

function renderRoad(fix) {
  const nearby = roadData && Date.now() - roadData.time < 300000 && distanceMeters(roadData.center, fix) < 375;
  const limit = nearby ? findRoadLimit(roadData.ways, fix) : null;
  roadLimit.textContent = limit ?? "—";
  const over = limit !== null && Number.isFinite(fix.speed) && fix.speed * 3.6 > limit + 3;
  roadStatus.textContent = over ? "! Vượt mức OSM" : limit ? "Giới hạn theo OSM" : "Chưa rõ giới hạn";
  speedPanel.classList.toggle("over-limit", over);
  roadSigns.replaceChildren();
  if (!nearby || fix.accuracy > 30) return;
  const closest = roadData.nodes.map((node) => ({
    icon: hazards[node.tags.hazard] || hazards[node.tags.traffic_calming] || hazards[node.tags.highway] || hazards[node.tags.traffic_sign],
    distance: distanceMeters(fix, { latitude: node.lat, longitude: node.lon })
  })).filter((item) => item.icon && item.distance <= 150).sort((a, b) => a.distance - b.distance);
  for (const { icon, distance } of closest.slice(0, 2)) {
    const chip = document.createElement("span");
    chip.className = "road-sign";
    chip.title = icon[1] + " gần vị trí hiện tại";
    chip.setAttribute("aria-label", chip.title + ", " + Math.ceil(distance / 10) * 10 + " mét");
    chip.textContent = icon[0] + " " + Math.ceil(distance / 10) * 10 + " m";
    roadSigns.append(chip);
  }
}

window.addEventListener("gpsfix", async ({ detail: fix }) => {
  latestRoadFix = fix;
  renderRoad(fix);
  const time = Date.now();
  if (fix.accuracy > 40 || (roadData && distanceMeters(roadData.center, fix) < 225 && time - roadData.time < 300000) ||
      roadRequest || time - roadAttempt < 12000) return;
  roadAttempt = time;
  const request = new AbortController();
  roadRequest = request;
  const timeout = setTimeout(() => request.abort(), 9000);
  const radius = "around:475," + fix.latitude.toFixed(4) + "," + fix.longitude.toFixed(4);
  const query = '[out:json][timeout:7];(way(' + radius +
    ')["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service)(|_link)$"];node(' +
    radius + ')["highway"~"^(crossing|traffic_signals|stop|give_way)$"];node(' +
    radius + ')["hazard"];node(' + radius + ')["traffic_calming"];node(' + radius +
    ')["traffic_sign"~"^(stop|give_way|school_zone|children|roadworks)$"];);out geom;';
  try {
    const result = await fetch("https://overpass-api.de/api/interpreter?data=" + encodeURIComponent(query), { signal: request.signal });
    if (!result.ok) return;
    const { elements } = await result.json();
    if (request.signal.aborted || roadRequest !== request) return;
    roadData = { center: fix, time, ways: elements.filter((item) => item.type === "way" && item.geometry && item.tags),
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
  roadStatus.textContent = "Chưa rõ giới hạn";
  roadSigns.replaceChildren();
  speedPanel.classList.remove("over-limit");
}
window.addEventListener("gpsstop", clearRoad);
window.addEventListener("gpsstale", clearRoad);
