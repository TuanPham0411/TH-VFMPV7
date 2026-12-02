const tileSize = .003;
const freshFor = 120000;
const keepFor = 600000;
const supportedTags = [
  "highway", "name", "ref", "oneway", "junction", "maxspeed", "maxspeed:forward",
  "maxspeed:backward", "traffic_sign", "traffic_calming", "hazard", "construction", "crossing",
  "barrier", "level_crossing", "bridge", "tunnel"
];

function roadTile(latitude, longitude) {
  if (latitude === null || longitude === null || latitude === "" || longitude === "") return null;
  const lat = Number(latitude);
  const lon = Number(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 85 || Math.abs(lon) > 180) return null;

  const x = Math.round(lon / tileSize);
  const y = Math.round(lat / tileSize);
  return {
    key: x + ":" + y,
    center: { latitude: +(y * tileSize).toFixed(3), longitude: +(x * tileSize).toFixed(3) }
  };
}

function overpassQuery({ latitude, longitude }) {
  const around = "(around:650," + latitude + "," + longitude + ")";
  const roads = "motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service";
  return `[out:json][timeout:7];(
    way${around}["highway"~"^(${roads})(|_link)$"];
    way${around}["highway"="construction"];
    way${around}["hazard"];
    node${around}["highway"~"^(crossing|traffic_signals|stop|give_way|mini_roundabout)$"];
    node${around}["railway"="level_crossing"];
    node${around}["hazard"];
    node${around}["traffic_calming"];
    node${around}["traffic_sign"];
    node${around}["barrier"~"^(gate|lift_gate|toll_booth)$"];
  );out geom;`;
}

function normalize(element) {
  if (!element.tags || !Number.isSafeInteger(element.id)) return null;
  const tags = Object.fromEntries(supportedTags.filter((key) => typeof element.tags[key] === "string")
    .map((key) => [key, element.tags[key].slice(0, 180)]));
  if (element.tags.railway === "level_crossing") tags.level_crossing = "yes";
  if (element.type === "node" && Number.isFinite(element.lat) && Number.isFinite(element.lon)) {
    return { id: element.id, type: "node", lat: element.lat, lon: element.lon, tags };
  }
  if (element.type === "way" && Array.isArray(element.geometry) && element.geometry.length >= 2 &&
      element.geometry.length <= 3000 && element.geometry.every((point) => Number.isFinite(point?.lat) && Number.isFinite(point?.lon))) {
    return { id: element.id, type: "way", geometry: element.geometry, tags };
  }
  return null;
}

export function createRoadLookup(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS road_cache (
    tile TEXT PRIMARY KEY, fetched INTEGER NOT NULL, payload TEXT NOT NULL
  )`);
  const read = db.prepare("SELECT fetched, payload FROM road_cache WHERE tile = ?");
  const write = db.prepare("INSERT OR REPLACE INTO road_cache VALUES (?, ?, ?)");
  const prune = db.prepare("DELETE FROM road_cache WHERE tile IN (SELECT tile FROM road_cache ORDER BY fetched DESC LIMIT -1 OFFSET 192)");
  const active = new Map();
  let recentRequests = [];
  let mapFallbackAt = 0;

  async function fetchOsmMap(center) {
    if (Date.now() - mapFallbackAt < 30000) return null;
    mapFallbackAt = Date.now();
    const { latitude, longitude } = center;
    const span = .003;
    const url = new URL("https://api.openstreetmap.org/api/0.6/map.json");
    url.searchParams.set("bbox", [longitude - span, latitude - span, longitude + span, latitude + span]
      .map((n) => n.toFixed(5)).join(","));
    try {
      const response = await fetch(url, {
        headers: { "User-Agent": "MPV7-Dashboard (+https://mpv7.th.io.vn)" },
        signal: AbortSignal.timeout(6500)
      });
      if (!response.ok) {
        console.warn("Road data upstream:", url.hostname, response.status);
        return null;
      }
      const data = await response.json();
      if (!Array.isArray(data.elements) || data.elements.length > 12000) return null;
      const nodes = new Map(data.elements.filter((entry) => entry.type === "node").map((entry) => [entry.id, entry]));
      const elements = [];
      for (const entry of data.elements) {
        if (entry.type === "node" && entry.tags) elements.push(entry);
        if (entry.type !== "way" || !Array.isArray(entry.nodes) || (!entry.tags?.highway && !entry.tags?.hazard)) continue;
        const geometry = entry.nodes.map((id) => nodes.get(id));
        if (!geometry.every(Boolean)) continue;
        elements.push({ ...entry, geometry: geometry.map(({ lat, lon }) => ({ lat, lon })) });
      }
      return { elements };
    } catch (error) {
      console.warn("Road data upstream:", url.hostname, error.name, error.cause?.code || "");
      return null;
    }
  }

  async function fetchRoads(tile) {
    const query = overpassQuery(tile.center);
    const providers = [
      ["https://overpass-api.de/api/interpreter", 4500],
      ["https://overpass.private.coffee/api/interpreter", 5500]
    ];
    let data;
    for (const [endpoint, timeout] of providers) {
      const hostname = new URL(endpoint).hostname;
      try {
        const url = new URL(endpoint);
        url.searchParams.set("data", query);
        const response = await fetch(url, {
          headers: { "User-Agent": "MPV7-Dashboard (+https://mpv7.th.io.vn)" },
          signal: AbortSignal.timeout(timeout)
        });
        if (!response.ok) {
          console.warn("Road data upstream:", hostname, response.status);
          continue;
        }
        const result = await response.json();
        if (!Array.isArray(result.elements) || result.remark || result.elements.length > 2400) {
          console.warn("Road data upstream:", hostname, "incomplete or oversized response");
          continue;
        }
        data = result;
        break;
      } catch (error) {
        console.warn("Road data upstream:", hostname, error.name, error.cause?.code || "");
      }
    }
    const radius = data ? 375 : 250;
    if (!data) data = await fetchOsmMap(tile.center);
    if (!data) throw new Error("OpenStreetMap hiện chưa trả dữ liệu.");
    const elements = data.elements.map(normalize).filter(Boolean);
    const payload = { source: "OpenStreetMap", center: tile.center, radius, fetchedAt: Date.now(),
      sourceUpdatedAt: data.osm3s?.timestamp_osm_base || null, elements };
    write.run(tile.key, payload.fetchedAt, JSON.stringify(payload));
    prune.run();
    return payload;
  }

  return async (latitude, longitude) => {
    const tile = roadTile(latitude, longitude);
    if (!tile) return { status: 400, payload: { error: "Tọa độ không hợp lệ." } };
    const now = Date.now();
    const cached = read.get(tile.key);
    if (cached && now - cached.fetched < freshFor) return { status: 200, payload: JSON.parse(cached.payload) };
    const fallback = () => cached && now - cached.fetched < keepFor
      ? { status: 200, payload: { ...JSON.parse(cached.payload), cached: true } }
      : { status: 503, payload: { error: "Dữ liệu đường bộ chưa sẵn sàng." } };

    recentRequests = recentRequests.filter((time) => now - time < 60000);
    if (!active.has(tile.key)) {
      if (active.size >= 2 || recentRequests.length >= 12) return fallback();
      recentRequests.push(now);
      active.set(tile.key, fetchRoads(tile).finally(() => active.delete(tile.key)));
    }
    try {
      return { status: 200, payload: await active.get(tile.key) };
    } catch {
      return fallback();
    }
  };
}
