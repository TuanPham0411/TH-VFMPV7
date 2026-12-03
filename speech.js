// Keep English product names and technical terms in their original pronunciation.
const englishSpeechTerms = /Chat\s*GPT|Hi[!,.\s-]+GPT|Google\s+Maps|OpenStreetMap|YouTube(?:\s+Music|\s+Premium)?|Bluetooth|Wi[- ‑]?Fi|CarPlay|Android\s+Auto|Google|Android|Apple|iPhone|GPS|GPT|USB|HDMI/giu;
const speechLanguages = { vi: "vi-VN", en: "en-US" };
let dashboardSpeech;

function splitDashboardSpeech(message) {
  const parts = [];
  let position = 0;
  for (const match of message.matchAll(englishSpeechTerms)) {
    const start = match.index;
    const end = start + match[0].length;
    if (/[\p{L}\p{N}]/u.test(message[start - 1] || "") ||
        /[\p{L}\p{N}]/u.test(message[end] || "")) continue;
    if (start > position) parts.push({ text: message.slice(position, start), language: "vi" });
    parts.push({ text: match[0], language: "en" });
    position = end;
  }
  if (position < message.length) parts.push({ text: message.slice(position), language: "vi" });

  // Attach separators to the preceding phrase instead of asking the engine to read them alone.
  const phrases = [];
  for (const part of parts) {
    if (!/[\p{L}\p{N}]/u.test(part.text)) {
      if (phrases.length) phrases.at(-1).text += part.text;
      continue;
    }
    const previous = phrases.at(-1);
    if (previous?.language === part.language) previous.text += part.text;
    else phrases.push(part);
  }
  return phrases.map(({ text, language }) => ({ text: text.trim(), language }));
}

function cancelDashboardSpeech(owner) {
  if (dashboardSpeech?.owner !== owner) return;
  dashboardSpeech = undefined;
  window.speechSynthesis.cancel();
}

function speakDashboardText(owner, message, { rate = 1, onComplete } = {}) {
  const engine = window.speechSynthesis;
  if (!engine || !window.SpeechSynthesisUtterance) return false;
  const parts = splitDashboardSpeech(message);
  if (!parts.length || (dashboardSpeech && dashboardSpeech.owner !== owner)) return false;
  cancelDashboardSpeech(owner);
  const voices = engine.getVoices();
  const utterances = parts.map(({ text, language }) => {
    const phrase = new SpeechSynthesisUtterance(text);
    phrase.lang = speechLanguages[language];
    phrase.rate = rate;
    const voice = voices.find(({ lang }) => lang.toLowerCase() === phrase.lang.toLowerCase()) ||
      voices.find(({ lang }) => lang.toLowerCase().split("-")[0] === language);
    if (voice) phrase.voice = voice;
    return phrase;
  });
  const current = { owner, utterances };
  dashboardSpeech = current;
  const finish = () => {
    if (dashboardSpeech !== current) return;
    dashboardSpeech = undefined;
    onComplete?.();
  };
  utterances.at(-1).onend = utterances.at(-1).onerror = finish;
  try {
    for (const utterance of utterances) engine.speak(utterance);
    return true;
  } catch {
    cancelDashboardSpeech(owner);
    return false;
  }
}
