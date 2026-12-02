const voiceWake = document.getElementById("voice-wake");
const voiceStatus = document.getElementById("voice-status");
const voiceQuestion = document.getElementById("voice-question");
const voiceAnswer = document.getElementById("voice-answer");
const voiceForm = document.getElementById("voice-form");
const voiceInput = document.getElementById("voice-input");
const voiceLogin = document.getElementById("voice-login");
const SpeechInput = window.SpeechRecognition || window.webkitSpeechRecognition;
const conversation = [];
let recognizer;
let micOn = false;
let recognitionActive = false;
let armedUntil = 0;
let voiceRequest;
let voiceSpeaking = false;
let voiceRestart;
let wakeHint = "Bật mic, nói “Hi GPT”, rồi đặt câu hỏi.";

function showVoiceStatus(message) { voiceStatus.textContent = message; }

function scheduleVoiceRecognition() {
  clearTimeout(voiceRestart);
  if (!micOn || recognitionActive || voiceRequest || voiceSpeaking || voiceView.hidden || document.hidden) return;
  voiceRestart = setTimeout(startVoiceRecognition, 250);
}

function stopVoiceMic() {
  clearTimeout(voiceRestart);
  micOn = false;
  armedUntil = 0;
  voiceWake.textContent = "Bật mic";
  voiceWake.setAttribute("aria-pressed", "false");
  if (recognitionActive) recognizer.abort();
  if (voiceSpeaking) window.speechSynthesis.cancel();
  voiceSpeaking = false;
}

function extractWakePhrase(transcript) {
  const match = /^\s*(?:hi|hai|hey|hây)\s*[!,.\s-]*g\s*p\s*t(?=$|[^a-z0-9])\s*[!,.?:\s-]*/iu.exec(transcript);
  return match ? transcript.slice(match[0].length).trim() : null;
}

function hearVoice(transcript) {
  const afterWake = extractWakePhrase(transcript);
  if (afterWake !== null) {
    if (!afterWake) {
      armedUntil = Date.now() + 20000;
      showVoiceStatus("Đang nghe câu hỏi…");
      return;
    }
    armedUntil = 0;
    sendVoiceQuestion(afterWake, true);
  } else if (Date.now() < armedUntil && transcript.trim()) {
    armedUntil = 0;
    sendVoiceQuestion(transcript, true);
  } else if (armedUntil) {
    armedUntil = 0;
    showVoiceStatus("Hãy gọi “Hi GPT” để đặt câu hỏi.");
  }
}

function startVoiceRecognition() {
  if (!micOn || recognitionActive || voiceRequest || voiceSpeaking || voiceView.hidden || document.hidden) return;
  if (!recognizer) {
    recognizer = new SpeechInput();
    recognizer.lang = "vi-VN";
    recognizer.continuous = true;
    recognizer.interimResults = false;
    recognizer.onresult = (event) => {
      if (!micOn || voiceView.hidden || voiceRequest) return;
      for (let index = event.resultIndex; index < event.results.length; index++) {
        if (!event.results[index].isFinal) continue;
        hearVoice(event.results[index][0].transcript);
        if (voiceRequest) break;
      }
    };
    recognizer.onerror = ({ error }) => {
      if (["aborted", "no-speech"].includes(error)) return;
      stopVoiceMic();
      showVoiceStatus(["not-allowed", "service-not-allowed"].includes(error)
        ? "Cần quyền micrô để nghe câu gọi. Bạn cũng có thể gõ câu hỏi."
        : "Không nhận được giọng nói. Hãy kiểm tra micrô hoặc gõ câu hỏi.");
    };
    recognizer.onend = () => {
      recognitionActive = false;
      scheduleVoiceRecognition();
    };
  }
  try {
    recognizer.start();
    recognitionActive = true;
    if (!armedUntil) showVoiceStatus("Đang chờ “Hi GPT”…");
  } catch {
    stopVoiceMic();
    showVoiceStatus("Không thể bật micrô. Bạn vẫn có thể gửi câu hỏi bằng chữ.");
  }
}

function readVoiceAnswer(answer) {
  if (!window.speechSynthesis || !window.SpeechSynthesisUtterance || voiceView.hidden || document.hidden) return false;
  const spoken = new SpeechSynthesisUtterance(answer);
  spoken.lang = "vi-VN";
  spoken.onend = spoken.onerror = () => {
    voiceSpeaking = false;
    scheduleVoiceRecognition();
  };
  voiceSpeaking = true;
  window.speechSynthesis.speak(spoken);
  return true;
}

async function sendVoiceQuestion(question, fromMic) {
  const message = question.trim().slice(0, 1200);
  if (!message || voiceRequest) return;
  const request = new AbortController();
  voiceRequest = request;
  if (recognitionActive) recognizer.abort();
  const button = voiceForm.querySelector("button");
  button.disabled = true;
  voiceQuestion.hidden = false;
  voiceQuestion.textContent = message;
  voiceAnswer.hidden = true;
  showVoiceStatus("ChatGPT đang trả lời…");
  try {
    const { answer } = await getJson("/api/voice-chat", {
      method: "POST", signal: request.signal, headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, history: conversation.slice(-6) })
    });
    if (voiceRequest !== request) return;
    conversation.push({ role: "user", content: message }, { role: "assistant", content: answer });
    if (conversation.length > 8) conversation.splice(0, conversation.length - 8);
    voiceAnswer.textContent = answer;
    voiceAnswer.hidden = false;
    voiceLogin.hidden = true;
    showVoiceStatus(micOn ? "Gọi “Hi GPT” để hỏi tiếp." : "Bạn có thể gửi câu hỏi tiếp theo.");
    if ((fromMic || micOn) && micOn) readVoiceAnswer(answer);
  } catch (error) {
    if (voiceRequest !== request) return;
    showVoiceStatus(error.message);
    if (error.message.includes("đăng nhập")) voiceLogin.hidden = false;
    if (error.message.includes("cấu hình") || error.message.includes("đăng nhập")) stopVoiceMic();
  } finally {
    if (voiceRequest === request) {
      voiceRequest = undefined;
      button.disabled = false;
      scheduleVoiceRecognition();
    }
  }
}

if (!SpeechInput) {
  voiceWake.disabled = true;
  wakeHint = "Trình duyệt chưa hỗ trợ nhận giọng nói. Hãy gõ câu hỏi.";
  showVoiceStatus(wakeHint);
}
voiceWake.addEventListener("click", () => {
  if (micOn) {
    stopVoiceMic();
    showVoiceStatus("Micrô đã tắt.");
    return;
  }
  if (!SpeechInput) return;
  micOn = true;
  voiceWake.textContent = "Tắt mic";
  voiceWake.setAttribute("aria-pressed", "true");
  startVoiceRecognition();
});
voiceForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const question = voiceInput.value;
  if (voiceRequest || !question.trim()) return;
  voiceInput.value = "";
  sendVoiceQuestion(question, false);
});
voiceLogin.addEventListener("click", () => document.getElementById("account-button").click());
document.getElementById("clear-voice-chat").addEventListener("click", () => {
  voiceRequest?.abort();
  voiceRequest = undefined;
  stopVoiceMic();
  conversation.length = 0;
  for (const item of [voiceQuestion, voiceAnswer]) {
    item.hidden = true;
    item.textContent = "";
  }
  voiceForm.querySelector("button").disabled = false;
  showVoiceStatus(wakeHint);
});
window.addEventListener("mpv7tabchange", ({ detail }) => {
  if (detail.tab !== "voice") stopVoiceMic();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stopVoiceMic();
});
