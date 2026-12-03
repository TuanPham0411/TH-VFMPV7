const roadAudioButton = document.getElementById("road-audio");
const roadAudioFeedback = document.getElementById("road-audio-feedback");
const RoadAudioContext = window.AudioContext || window.webkitAudioContext;
const roadSpeech = window.speechSynthesis;
const spokenRoadPoints = new Map();
let roadAudio;
let roadAudioEnabled = false;
let roadUtterance;
let roadLastSound = 0;
let roadAudioLimit = null;
let roadLimitSince = 0;
let roadLimitSpoken = null;
let overSince = null;
let overSpoken = false;
let hadRoadFix = false;

if (!RoadAudioContext && !roadSpeech) roadAudioButton.disabled = true;

function roadTone(alarm) {
  if (roadAudio?.state !== "running") return;
  const start = roadAudio.currentTime;
  for (const offset of alarm ? [0, .18] : [0]) {
    const oscillator = roadAudio.createOscillator();
    const volume = roadAudio.createGain();
    const at = start + offset;
    oscillator.frequency.value = alarm ? 850 : 590;
    volume.gain.setValueAtTime(.0001, at);
    volume.gain.exponentialRampToValueAtTime(.13, at + .015);
    volume.gain.exponentialRampToValueAtTime(.0001, at + .13);
    oscillator.connect(volume).connect(roadAudio.destination);
    oscillator.start(at);
    oscillator.stop(at + .13);
  }
}

function playRoadAlert(message, { alarm = false, force = false } = {}) {
  if (!roadAudioEnabled || document.hidden || dashboardView.hidden) return false;
  const current = Date.now();
  if (!force && (current - roadLastSound < 8000 || roadSpeech?.speaking)) return false;
  roadLastSound = current;
  roadAudioFeedback.textContent = message;
  roadTone(alarm);
  if (roadSpeech && window.SpeechSynthesisUtterance) {
    const phrase = new SpeechSynthesisUtterance(message);
    phrase.lang = "vi-VN";
    const voices = roadSpeech.getVoices();
    const vietnamese = voices.find(({ lang }) => /^vi(?:-|$)/i.test(lang));
    if (vietnamese) phrase.voice = vietnamese;
    phrase.rate = 1.03;
    phrase.onend = phrase.onerror = () => {
      if (roadUtterance === phrase) roadUtterance = undefined;
    };
    roadUtterance = phrase;
    roadSpeech.speak(phrase);
  }
  return true;
}

roadAudioButton.addEventListener("click", () => {
  roadAudioEnabled = !roadAudioEnabled;
  roadAudioButton.setAttribute("aria-pressed", String(roadAudioEnabled));
  roadAudioButton.title = roadAudioEnabled ? "Tắt âm báo tiếng Việt" : "Bật âm báo tiếng Việt";
  if (!roadAudioEnabled) {
    if (roadUtterance) roadSpeech?.cancel();
    roadAudioFeedback.textContent = "Đã tắt âm báo.";
    return;
  }
  if (RoadAudioContext) {
    try {
      roadAudio ||= new RoadAudioContext();
      const resumed = roadAudio.resume();
      if (!roadSpeech) resumed.then(() => roadTone(false)).catch(() => {});
      else resumed.catch(() => {});
    } catch {
      // Speech may still be available when Web Audio is blocked.
    }
  }
  playRoadAlert("Đã bật âm báo.", { force: true });
});

window.addEventListener("mpv7roadalert", ({ detail: { fix, limit, over, alerts } }) => {
  hadRoadFix = true;
  const now = Date.now();
  if (limit !== roadAudioLimit) {
    roadAudioLimit = limit;
    roadLimitSince = now;
    overSince = null;
    overSpoken = false;
  }
  if (!over) {
    overSince = null;
    if (limit === null || !Number.isFinite(fix.speed) || fix.speed * 3.6 <= limit) overSpoken = false;
  } else {
    overSince ??= now;
  }
  if (!roadAudioEnabled) return;
  if (overSince !== null && now - overSince >= 1800 && !overSpoken &&
      playRoadAlert("Vượt tốc độ theo bản đồ. Giới hạn " + limit + " ki lô mét trên giờ.", { alarm: true })) {
    overSpoken = true;
    roadLimitSpoken = limit;
    return;
  }
  if (Number.isFinite(fix.speed) && fix.speed >= 3 && Number.isFinite(fix.heading)) {
    for (const { icon, distance, location } of alerts) {
      if (distance < 20 || distance > 150) continue;
      const { x, y } = project(location, fix);
      const bearing = Math.atan2(x, y) * 180 / Math.PI;
      const angle = Math.abs(((fix.heading - bearing + 540) % 360) - 180);
      if (angle > 42) continue;
      const key = icon[1] + ":" + location.lat.toFixed(4) + ":" + location.lon.toFixed(4);
      if (now - (spokenRoadPoints.get(key) || 0) < 180000) continue;
      if (playRoadAlert(icon[1] + ", cách khoảng " + Math.ceil(distance / 10) * 10 + " mét.")) {
        spokenRoadPoints.set(key, now);
        for (const [point, time] of spokenRoadPoints) if (now - time >= 180000) spokenRoadPoints.delete(point);
        return;
      }
    }
  }
  if (!over && limit !== null && limit !== roadLimitSpoken && now - roadLimitSince >= 1800 &&
      playRoadAlert("Giới hạn theo bản đồ, " + limit + " ki lô mét trên giờ.")) roadLimitSpoken = limit;
});

window.addEventListener("gpsstale", () => {
  if (hadRoadFix && tracking.textContent !== "Bật GPS") playRoadAlert("Mất tín hiệu GPS.");
  hadRoadFix = false;
  roadAudioLimit = roadLimitSpoken = overSince = null;
  overSpoken = false;
});
window.addEventListener("mpv7tabchange", ({ detail }) => {
  if (detail.tab !== "gps" && roadUtterance) roadSpeech?.cancel();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden && roadUtterance) roadSpeech?.cancel();
});
