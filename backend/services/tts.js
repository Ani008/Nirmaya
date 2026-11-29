// Text-to-speech for Hindi and Marathi, using Gemini TTS.
//
// Why this exists: the browser's built-in voices (speechSynthesis) depend on what is installed on
// the patient's phone, and many phones have no Marathi voice. Gemini TTS speaks both languages well.
//
// Free-tier friendly:
//   - Fixed sentences (hospital steps, system messages) are generated once and kept in tts-cache/,
//     so they cost nothing after the first time. `npm run tts:warm` fills the cache ahead of time.
//   - Sentences about the patient (the summary) are NOT written to disk, for privacy.
//   - If the first TTS model hits its free quota or is overloaded, the next model in GEMINI_TTS_MODELS
//     is tried (the daily quota is counted per model). Overloaded (503) answers are retried briefly first.
//   - Uses generateContent on the v1beta API, which is where the Gemini 3.8 TTS models live.
//   - If everything fails the app falls back to the phone's own voice, so narration never breaks.
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { GoogleGenAI } = require("@google/genai");
const log = require("./log");

class TtsError extends Error {
  constructor(code, message, status) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const LANGUAGE_TAG = { hi: "hi-IN", mr: "mr-IN", en: "en-IN" };
const QUOTA_COOLDOWN_MS = 5 * 60 * 1000; // after a 429, skip that model for a while
const MODEL_MISSING_COOLDOWN_MS = 5 * 60 * 1000;
const BUSY_RETRIES = 2; // a 503 "overloaded" is usually gone a second later
const BUSY_WAIT_MS = 1200;
const EXT_TO_MIME = { mp3: "audio/mpeg", ogg: "audio/ogg", wav: "audio/wav" };

const splitList = (value) =>
  String(value || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

// Small spelling fixes so the voice reads these correctly instead of guessing.
function normalizeForSpeech(text, lang) {
  let t = String(text || "").replace(/\s+/g, " ").trim();
  if (lang === "hi" || lang === "mr") {
    t = t
      .replace(/₹\s?(\d+)/g, "$1 रुपये")
      .replace(/\bRs\.?\s?(\d+)/gi, "$1 रुपये")
      .replace(/\bOPD\b/g, "ओपीडी")
      .replace(/डॉ\./g, "डॉक्टर");
  }
  return t;
}

// Raw 16-bit mono PCM -> a WAV file the browser can play.
function pcmToWav(pcm, sampleRate = 24000) {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

// generateContent puts the audio in candidates[0].content.parts[n].inlineData
function findAudio(response) {
  for (const candidate of (response && response.candidates) || []) {
    for (const part of (candidate.content && candidate.content.parts) || []) {
      const inline = part && (part.inlineData || part.inline_data);
      if (inline && inline.data) return { data: inline.data, mime: inline.mimeType || inline.mime_type };
    }
  }
  return null;
}

// Turns Gemini's audio into { buffer, ext, mime }, whatever format came back.
function readAudio(response) {
  const block = findAudio(response);
  if (!block) {
    const why = response && response.candidates && response.candidates[0] && response.candidates[0].finishReason;
    throw new TtsError("TTS_EMPTY", `Gemini returned no audio${why ? ` (${why})` : ""}.`, 502);
  }

  let buffer = Buffer.from(block.data, "base64");
  const mime = String(block.mime || "audio/wav").toLowerCase();

  if (mime.includes("mp3") || mime.includes("mpeg")) return { buffer, ext: "mp3", mime: EXT_TO_MIME.mp3 };
  if (mime.includes("ogg") || mime.includes("opus")) return { buffer, ext: "ogg", mime: EXT_TO_MIME.ogg };

  // WAV already has a header. Raw PCM (older models, or "audio/L16;rate=24000") needs one added.
  const hasHeader = buffer.length > 12 && buffer.toString("ascii", 0, 4) === "RIFF";
  if (!hasHeader) {
    const rate = Number((/rate=(\d+)/.exec(mime) || [])[1]) || 24000;
    buffer = pcmToWav(buffer, rate);
  }
  return { buffer, ext: "wav", mime: EXT_TO_MIME.wav };
}

function statusOf(err) {
  const raw = (err && (err.status || err.statusCode)) || (err && err.error && err.error.code);
  return Number(raw) || 0;
}

function messageOf(err) {
  const raw = String((err && err.message) || err || "");
  try {
    const parsed = JSON.parse(raw);
    if (parsed && parsed.error && parsed.error.message) return parsed.error.message;
  } catch {
    /* not JSON */
  }
  return raw;
}

// quota | busy | model | key | other
function classify(err) {
  const status = statusOf(err);
  const low = messageOf(err).toLowerCase();
  if (status === 503 || status === 500 || status === 504 || low.includes("overloaded") || low.includes("unavailable")) return "busy";
  if (status === 429 || low.includes("resource_exhausted") || low.includes("quota")) return "quota";
  if (status === 404 || low.includes("not found") || low.includes("is not supported")) return "model";
  if (status === 401 || status === 403 || low.includes("api key not valid")) return "key";
  return "other";
}

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Gemini TTS did not answer within ${ms / 1000}s`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function createSpeechService(options = {}) {
  const cacheDir = options.cacheDir || process.env.TTS_CACHE_DIR || path.join(__dirname, "..", "tts-cache");
  const models =
    options.models || splitList(process.env.GEMINI_TTS_MODELS || "gemini-3.8-flash-lite-tts,gemini-3.8-flash-tts");
  const voice = options.voice || process.env.GEMINI_TTS_VOICE || "Kore";
  const style = (options.style !== undefined ? options.style : process.env.GEMINI_TTS_STYLE || "").trim();
  const format = "wav"; // 3.8 TTS returns a complete WAV on normal requests
  const enabledLangs = new Set(["hi", "mr"]);
  if (options.english || process.env.GEMINI_TTS_ENGLISH === "true") enabledLangs.add("en");

  const MAX_CHARS = 700;
  const TIMEOUT_MS = options.timeoutMs || 30000;
  const MAX_CACHE_FILES = 500;
  const PER_MINUTE = options.perMinute || 30; // new (uncached) generations per client per minute

  let client = null;
  const getClient =
    options.getClient ||
    (() => {
      if (!client) client = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY, apiVersion: "v1beta" });
      return client;
    });
  const hasKey = options.hasKey || (() => Boolean((process.env.GEMINI_API_KEY || "").trim()));

  const inflight = new Map(); // same sentence asked twice at once = one Gemini call
  const blockedUntil = new Map(); // model -> timestamp
  const recent = new Map(); // client id -> timestamps of recent generations
  let languageHintWorks = true; // turned off if Gemini rejects the language field

  function cacheKey(text, lang) {
    return crypto.createHash("sha256").update([voice, style, lang, text].join("\u0001")).digest("hex").slice(0, 40);
  }

  function readCache(key) {
    for (const ext of ["mp3", "ogg", "wav"]) {
      const file = path.join(cacheDir, `${key}.${ext}`);
      try {
        const buffer = fs.readFileSync(file);
        const now = new Date();
        fs.utimes(file, now, now, () => {});
        return { buffer, ext, mime: EXT_TO_MIME[ext] };
      } catch {
        /* not cached under this extension */
      }
    }
    return null;
  }

  function writeCache(key, audio) {
    try {
      fs.mkdirSync(cacheDir, { recursive: true });
      if (fs.readdirSync(cacheDir).length >= MAX_CACHE_FILES) return; // safety cap, never evicts
      const file = path.join(cacheDir, `${key}.${audio.ext}`);
      const temp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(temp, audio.buffer);
      fs.renameSync(temp, file);
    } catch (err) {
      log.warn(`Could not save TTS cache file: ${err.message}`);
    }
  }

  function allow(clientId) {
    const now = Date.now();
    const stamps = (recent.get(clientId) || []).filter((t) => now - t < 60000);
    if (stamps.length >= PER_MINUTE) {
      recent.set(clientId, stamps);
      return false;
    }
    stamps.push(now);
    recent.set(clientId, stamps);
    if (recent.size > 2000) {
      for (const [id, list] of recent) if (!list.some((t) => now - t < 60000)) recent.delete(id);
    }
    return true;
  }

  async function callModel(model, text, lang, withLanguage) {
    const part = { text };
    if (style) part.speechMetadata = { style };

    const speechConfig = { voiceConfig: { voice } };
    if (withLanguage) speechConfig.languageCode = LANGUAGE_TAG[lang];

    const response = await withTimeout(
      getClient().models.generateContent({
        model,
        contents: [{ role: "user", parts: [part] }],
        config: { responseModalities: ["AUDIO"], speechConfig },
      }),
      TIMEOUT_MS
    );
    return readAudio(response);
  }

  // Marathi and Hindi share a script, so telling Gemini which language it is helps the accent.
  // If Gemini rejects the language field, retry once without it and stop sending it.
  async function callWithLanguageHint(model, text, lang) {
    try {
      return await callModel(model, text, lang, languageHintWorks);
    } catch (err) {
      if (languageHintWorks && statusOf(err) === 400 && /language|speech_?config|speaker|voice/i.test(messageOf(err))) {
        languageHintWorks = false;
        log.warn(`Gemini rejected the language hint (${messageOf(err)}). Continuing without it.`);
        return callModel(model, text, lang, false);
      }
      throw err;
    }
  }

  async function generate(text, lang) {
    if (!hasKey()) {
      throw new TtsError("TTS_KEY_NOT_SET", "GEMINI_API_KEY is not set, so new speech cannot be generated.", 503);
    }

    let lastError = null;
    let sawQuota = false;
    for (const model of models) {
      if ((blockedUntil.get(model) || 0) > Date.now()) {
        sawQuota = true;
        continue;
      }
      try {
        let audio = null;
        for (let attempt = 0; ; attempt++) {
          try {
            audio = await callWithLanguageHint(model, text, lang);
            break;
          } catch (err) {
            if (classify(err) !== "busy" || attempt >= BUSY_RETRIES) throw err;
            log.warn(`TTS model ${model} is busy, retrying (${attempt + 1}/${BUSY_RETRIES})...`);
            await new Promise((resolve) => setTimeout(resolve, BUSY_WAIT_MS * (attempt + 1)));
          }
        }
        log.ok(`TTS ${lang} via ${model} (${(audio.buffer.length / 1024).toFixed(0)} KB)`);
        return audio;
      } catch (err) {
        const kind = classify(err);
        log.warn(`TTS model ${model} failed [${kind}]: ${messageOf(err)}`);
        if (kind === "quota") {
          blockedUntil.set(model, Date.now() + QUOTA_COOLDOWN_MS);
          sawQuota = true;
        } else if (kind === "model") {
          blockedUntil.set(model, Date.now() + MODEL_MISSING_COOLDOWN_MS);
          lastError = err;
        } else if (kind === "busy") {
          lastError = err; // overloaded even after retries: try the next model
        } else if (kind === "key") {
          throw new TtsError("TTS_KEY_REJECTED", "Gemini rejected the API key for text-to-speech.", 503);
        } else {
          lastError = err;
        }
      }
    }
    if (sawQuota && !lastError) {
      throw new TtsError("TTS_QUOTA", "Free text-to-speech quota is used up for now. Try again later.", 429);
    }
    throw new TtsError("TTS_FAILED", messageOf(lastError) || "Text-to-speech failed.", 502);
  }

  // Returns { buffer, ext, mime, cache: "hit" | "miss" | "shared" }.
  // persist=true keeps the audio on disk (only for fixed sentences, never for patient details).
  async function getSpeech({ text, lang, persist = false, clientId = "local" }) {
    if (!enabledLangs.has(lang)) {
      throw new TtsError("TTS_LANG_UNSUPPORTED", `Server speech is not enabled for "${lang}".`, 400);
    }
    const spoken = normalizeForSpeech(text, lang);
    if (!spoken) throw new TtsError("TTS_NO_TEXT", "No text to speak.", 400);
    if (spoken.length > MAX_CHARS) {
      throw new TtsError("TTS_TOO_LONG", `Text is longer than ${MAX_CHARS} characters.`, 400);
    }

    const key = cacheKey(spoken, lang);
    const hit = readCache(key);
    if (hit) return { ...hit, cache: "hit" };

    const pending = inflight.get(key);
    if (pending) return { ...(await pending), cache: "shared" };

    if (!allow(clientId)) {
      throw new TtsError("TTS_RATE_LIMIT", "Too many speech requests. Please wait a moment.", 429);
    }

    const job = generate(spoken, lang)
      .then((audio) => {
        if (persist) writeCache(key, audio);
        return audio;
      })
      .finally(() => inflight.delete(key));
    inflight.set(key, job);
    return { ...(await job), cache: "miss" };
  }

  function info() {
    return { models, voice, format, languages: [...enabledLangs], cacheDir };
  }

  return { getSpeech, normalizeForSpeech, info, TtsError };
}

module.exports = createSpeechService();
module.exports.createSpeechService = createSpeechService;
module.exports.TtsError = TtsError;
module.exports.pcmToWav = pcmToWav;