// Talks to the backend. In dev, Vite proxies /api to localhost:5000; in Docker, nginx does.

export class ApiError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

// Sends the recorded audio and the selected language. Returns the backend's JSON.
export async function sendVoice(blob, lang) {
  const form = new FormData();
  const ext = blob.type.includes("mp4") ? "m4a" : blob.type.includes("ogg") ? "ogg" : "webm";
  form.append("audio", blob, `recording.${ext}`);
  form.append("lang", lang);

  let response;
  try {
    response = await fetch("/api/voice", { method: "POST", body: form });
  } catch {
    throw new ApiError("NETWORK", "Could not reach the server.");
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    /* non-JSON error page */
  }

  if (!response.ok) {
    // No JSON body means the request never reached our API (for example the backend is not running)
    if (!data) throw new ApiError("NETWORK", "Could not reach the server.");
    throw new ApiError(data.error || "SERVER_ERROR", data.message || "Server error");
  }
  return data;
}

// Asks the backend whether a Gemini key is set. Returns null when the backend cannot be reached.
export async function getHealth() {
  try {
    const response = await fetch("/api/health");
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}

export async function fetchSpeech(text, lang, persist, signal) {
  let response;
  try {
    response = await fetch("/api/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, lang, persist }),
      signal,
    });
  } catch {
    throw new ApiError("NETWORK", "Could not reach the server.");
  }

  if (!response.ok) {
    let data = null;
    try {
      data = await response.json();
    } catch {
      /* non-JSON error page */
    }
    throw new ApiError(data?.error || "SERVER_ERROR", data?.message || "Speech request failed");
  }

  const type = response.headers.get("content-type") || "";
  if (!type.startsWith("audio/")) throw new ApiError("NOT_AUDIO", "The server did not return audio.");
  return response.blob();
}
// Medicine walkthrough: sends either the prescription photo or a recording of what the doctor said.
// Returns { status: "ok", medicines, steps, pharmacy, ... } or { status: "not_found", message }.
export async function sendMedicines({ image, audio, lang }) {
  const form = new FormData();
  if (image) {
    const ext = image.type.includes("png") ? "png" : image.type.includes("webp") ? "webp" : "jpg";
    form.append("image", image, `prescription.${ext}`);
  } else if (audio) {
    const ext = audio.type.includes("mp4") ? "m4a" : audio.type.includes("ogg") ? "ogg" : "webm";
    form.append("audio", audio, `doctor.${ext}`);
  }
  form.append("lang", lang);

  let response;
  try {
    response = await fetch("/api/medicines", { method: "POST", body: form });
  } catch {
    throw new ApiError("NETWORK", "Could not reach the server.");
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    /* non-JSON error page */
  }

  if (!response.ok) {
    if (!data) throw new ApiError("NETWORK", "Could not reach the server.");
    throw new ApiError(data.error || "SERVER_ERROR", data.message || "Server error");
  }
  return data;
}
