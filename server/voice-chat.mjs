const apiKey = process.env.OPENAI_API_KEY || "";
export const voiceChatEnabled = Boolean(apiKey);
const accountTimes = new Map();
let dayNumber;
let dayRequests = 0;

export async function askVoiceChat(subject, body) {
  if (!apiKey) return { status: 503, payload: { error: "ChatGPT chưa được cấu hình trên máy chủ." } };
  const message = typeof body?.message === "string" ? body.message.trim() : "";
  if (!message || message.length > 1200) {
    return { status: 400, payload: { error: "Nhập câu hỏi từ 1 đến 1.200 ký tự." } };
  }

  const time = Date.now();
  const day = Math.floor(time / 86400000);
  if (dayNumber !== day) {
    dayNumber = day;
    dayRequests = 0;
    accountTimes.clear();
  }
  const account = accountTimes.get(subject) || { at: 0, count: 0 };
  if (dayRequests >= 150 || account.count >= 35 || time - account.at < 2500) {
    return { status: 429, payload: { error: "Đã tới giới hạn trò chuyện. Hãy thử lại sau." } };
  }
  accountTimes.set(subject, { at: time, count: account.count + 1 });
  dayRequests++;

  const history = Array.isArray(body.history) ? body.history.slice(-6).filter((item) =>
    ["user", "assistant"].includes(item?.role) && typeof item.content === "string" && item.content.trim()
  ).map(({ role, content }) => ({ role, content: content.slice(0, 1200) })) : [];
  try {
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "gpt-4.1-mini",
        instructions: "Bạn là ChatGPT trên bảng điều khiển xe. Trả lời bằng ngôn ngữ của người dùng, ngắn gọn, ưu tiên câu đơn giản dễ nghe. Không giả định rằng bạn có vị trí, dữ liệu xe hoặc thông tin thời gian thực. Không yêu cầu người lái nhìn màn hình khi đang lái.",
        max_output_tokens: 220,
        store: false,
        input: [...history, { role: "user", content: message }]
      }),
      signal: AbortSignal.timeout(20000)
    });
    if (!response.ok) {
      console.warn("Voice chat upstream:", response.status);
      return { status: 502, payload: { error: "ChatGPT chưa trả lời được. Hãy thử lại sau." } };
    }
    const data = await response.json();
    const answer = (data.output || []).flatMap((item) => item.content || [])
      .filter((item) => item.type === "output_text" && typeof item.text === "string")
      .map((item) => item.text).join("\n").trim();
    if (answer) return { status: 200, payload: { answer } };
  } catch (error) {
    console.warn("Voice chat upstream:", error.name);
  }
  return { status: 502, payload: { error: "ChatGPT chưa trả lời được. Hãy thử lại sau." } };
}
