// Sends the patient's audio to Gemini and gets back structured data (not free text).
// Gemini only listens and extracts. The hospital steps come from the rules file.
const fs = require("fs");
const { GoogleGenAI } = require("@google/genai");
const { departmentIds, departmentHints, DEFAULT_DEPARTMENT } = require("./rules");
const log = require("./log");

// Check the current free Flash model name in Google AI Studio and override it in .env if needed.
// Models are tried in order. If the first is overloaded (503) or out of quota (429), the next one answers.
// Example .env:  GEMINI_MODEL=gemini-flash-lite-latest   GEMINI_MODEL_FALLBACKS=gemini-3.8-flash
const MODEL = process.env.GEMINI_MODEL || "gemini-flash-lite-latest";
const FALLBACK_MODELS = String(process.env.GEMINI_MODEL_FALLBACKS || "")
  .split(",")
  .map((m) => m.trim())
  .filter((m) => m && m !== MODEL);
const TIMEOUT_MS = 45000;

const LANGUAGE_NAMES = { mr: "Marathi", hi: "Hindi", en: "English" };

function geminiConfigured() {
  return Boolean((process.env.GEMINI_API_KEY || "").trim());
}

// Created on first use so the server can start (and show its main screen) without any key.
let client = null;
function getClient() {
  if (!client) {
    client = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      apiVersion: "v1beta",
    });
  }
  return client;
}

function buildPrompt(lang) {
  const language = LANGUAGE_NAMES[lang] || "English";
  return `You are a patient-intake assistant for a government hospital OPD in Maharashtra, India.
The audio is a patient (or a family member) speaking in Marathi, Hindi, English, or a mix of them.

Return JSON only. Rules:
- Never invent details. If something was not said, use null (or an empty list).
- Do NOT diagnose and do NOT suggest medicines or treatment.
- intelligible: false if the audio is silent, only noise, or you cannot make out the words.
- relevant: false if the speech has nothing to do with a health problem or a hospital visit.
- name, age (a number), gender ("male", "female" or "other"), duration (like "2 days"): only if said.
- symptoms: short English phrases, for example ["fever", "body ache"].
- emergency: true ONLY for chest pain, trouble breathing, heavy bleeding, fainting, seizure, or stroke signs.
- department: choose exactly one id from this list. If unsure, use "${DEFAULT_DEPARTMENT}".
${departmentHints()}
- transcript: what was said, in the original language.
- summary: ONE short sentence in ${language}, for example name, age, symptoms and duration, using only what was said.
- possibleCause: ONE short, simple sentence in ${language} saying what the symptoms MAY be related to. Use soft words like "may" or "could". Never be certain. No medicine names. Use null if there is not enough information.
Write summary and possibleCause in ${language}, in plain words without medical jargon.`;
}

const SCHEMA = {
  type: "object",
  properties: {
    intelligible: { type: "boolean" },
    relevant: { type: "boolean" },
    name: { type: "string", nullable: true },
    age: { type: "number", nullable: true },
    gender: { type: "string", nullable: true },
    symptoms: { type: "array", items: { type: "string" } },
    duration: { type: "string", nullable: true },
    emergency: { type: "boolean" },
    department: { type: "string", enum: departmentIds() },
    transcript: { type: "string" },
    summary: { type: "string" },
    possibleCause: { type: "string", nullable: true },
  },
  required: [
    "intelligible",
    "relevant",
    "symptoms",
    "emergency",
    "department",
    "transcript",
    "summary",
  ],
};

// "audio/webm;codecs=opus" -> "audio/webm"
function cleanMimeType(mime) {
  return (mime || "audio/webm").split(";")[0].trim() || "audio/webm";
}

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const e = new Error(`Gemini did not answer within ${ms / 1000}s (check internet, key and model name)`);
      e.code = "GEMINI_TIMEOUT";
      reject(e);
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// Gemini's ApiError message is often a JSON string: '{"error":{"code":400,"message":"..."}}'
function readableMessage(err) {
  const raw = String((err && err.message) || err || "");
  try {
    const parsed = JSON.parse(raw);
    if (parsed?.error?.message) return parsed.error.message;
  } catch {
    /* not JSON, use as is */
  }
  return raw;
}

// Turns any Gemini failure into { code, problem, fix } so the terminal says what to do next.
function explainGeminiError(err) {
  const status = err && err.status;
  const msg = readableMessage(err);
  const low = msg.toLowerCase();
  const netCode = err?.cause?.code || err?.code;

  if (err && err.code === "GEMINI_TIMEOUT") {
    return { code: "GEMINI_TIMEOUT", problem: msg, fix: "Check your internet connection. Large audio can also be slow; try a shorter recording." };
  }
  if (err && err.code === "GEMINI_EMPTY") {
    return { code: "GEMINI_EMPTY", problem: msg, fix: "Gemini blocked or returned nothing. Try again; if it repeats, change GEMINI_MODEL." };
  }
  if (err && err.code === "GEMINI_BAD_JSON") {
    return { code: "GEMINI_BAD_JSON", problem: msg, fix: "The model did not follow the JSON format. Try again or use a newer GEMINI_MODEL." };
  }
  if (["ENOTFOUND", "ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "EAI_AGAIN"].includes(netCode) || low.includes("fetch failed")) {
    return { code: "NO_INTERNET", problem: `Could not reach Google (${netCode || "network error"}).`, fix: "Check the internet connection, VPN or proxy on the machine running the backend." };
  }
  if (low.includes("api key not valid") || low.includes("api_key_invalid") || (status === 400 && low.includes("api key"))) {
    return { code: "BAD_API_KEY", problem: "Gemini says the API key is not valid.", fix: "Copy the key again from Google AI Studio into backend/.env (GEMINI_API_KEY=...) with no quotes or spaces, then restart the backend." };
  }
  if (status === 401 || status === 403) {
    if (low.includes("location") || low.includes("region")) {
      return { code: "REGION", problem: msg, fix: "Gemini is not available from this location. Try another network or a VPN." };
    }
    return { code: "KEY_REJECTED", problem: msg, fix: "The key was rejected. Check it is a Gemini API key from AI Studio and that the Generative Language API is enabled for it." };
  }
  if (status === 404) {
    return { code: "BAD_MODEL", problem: `Model "${MODEL}" was not found for this key.`, fix: "Fix GEMINI_MODEL in backend/.env (copy the exact model name from Google AI Studio) and restart." };
  }
  if (status === 429) {
    return { code: "QUOTA", problem: "Rate limit or free quota reached.", fix: "Wait a minute and try again, or use a different key/model." };
  }
  if (status === 400 && (low.includes("mime") || low.includes("audio") || low.includes("unsupported"))) {
    return { code: "BAD_AUDIO", problem: msg, fix: "Gemini did not accept this audio format. Test with backend/test.ogg (npm run test:gemini) to confirm the key works; if only webm fails, the audio needs converting to ogg/mp3/wav." };
  }
  if (status === 400) {
    return { code: "BAD_REQUEST", problem: msg, fix: "Gemini rejected the request. Read the message above; it usually names the field." };
  }
  if (status >= 500) {
    return { code: "GEMINI_DOWN", problem: msg || `Gemini server error (${status}).`, fix: "Gemini is overloaded or down. Wait a few seconds and try again." };
  }
  return { code: "GEMINI_ERROR", problem: msg || "Unknown error", fix: "See the message above." };
}

// Runs once at startup: checks the key and the model name without sending any audio.
async function checkGemini() {
  if (!geminiConfigured()) {
    log.warn("GEMINI_API_KEY is empty. Add it to backend/.env and restart. Recordings will be saved but not analysed.");
    return false;
  }
  try {
    await withTimeout(getClient().models.get({ model: MODEL }), 15000);
    log.ok(`Gemini key works and model "${MODEL}" exists`);
    return true;
  } catch (err) {
    const e = explainGeminiError(err);
    log.fail(`Gemini check failed [${e.code}]: ${e.problem}`);
    log.hint(e.fix);
    return false;
  }
}

// One generateContent call that must answer with JSON matching `schema`.
async function callGemini({ parts, schema, model = MODEL, maxOutputTokens = 1500 }) {
  return withTimeout(
    getClient().models.generateContent({
      model,
      contents: [{ role: "user", parts }],
      config: {
        responseMimeType: "application/json",
        responseSchema: schema,
        temperature: 0.1,
        maxOutputTokens, // stops a runaway repeat loop from filling the screen
      },
    }),
    TIMEOUT_MS
  );
}

// Tries MODEL, then each fallback model, and returns the parsed JSON answer.
// Throws an error with a .gemini field ({ code, problem, fix }).
async function generateJson({ parts, schema, maxOutputTokens }) {
  let response;
  try {
    const models = [MODEL, ...FALLBACK_MODELS];
    let lastErr = null;
    for (const model of models) {
      try {
        try {
          response = await callGemini({ parts, schema, model, maxOutputTokens });
        } catch (err) {
          // Gemini sometimes answers 503 "overloaded". One quick retry usually fixes it.
          if (err && err.status === 503) {
            log.warn(`${model} is busy (503). Retrying once...`);
            await new Promise((r) => setTimeout(r, 1500));
            response = await callGemini({ parts, schema, model, maxOutputTokens });
          } else {
            throw err;
          }
        }
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
        const status = err && err.status;
        if (model !== models[models.length - 1] && (status === 503 || status === 429 || status === 404)) {
          log.warn(`${model} failed (${status}). Trying ${models[models.indexOf(model) + 1]}...`);
          continue;
        }
        throw err;
      }
    }
    if (lastErr) throw lastErr;

    const text = (response.text || "").trim();
    if (!text) {
      const reason =
        response.promptFeedback?.blockReason ||
        response.candidates?.[0]?.finishReason ||
        "no text returned";
      const e = new Error(`Gemini returned an empty answer (${reason}).`);
      e.code = "GEMINI_EMPTY";
      throw e;
    }

    log.ok("Gemini replied");
    console.log(log.dim(text));

    try {
      return JSON.parse(text);
    } catch {
      const e = new Error("Gemini's answer was not valid JSON.");
      e.code = "GEMINI_BAD_JSON";
      throw e;
    }
  } catch (err) {
    err.gemini = explainGeminiError(err);
    throw err;
  }
}

// Small models sometimes add stray notes after the real sentence, for example
// "...असू शकतात।idan_age_gender_..._null_checked". Keep only the real sentence(s) so the patient never sees it.
function cleanSentence(value) {
  if (typeof value !== "string") return value;
  let t = value.replace(/\s+/g, " ").trim();
  // machine notes contain underscores. Cut at the last sentence end before the first one,
  // or, if there is no sentence end before it, just drop that chunk.
  const us = t.indexOf("_");
  if (us !== -1) {
    const head = t.slice(0, us);
    const end = Math.max(head.lastIndexOf("."), head.lastIndexOf("।"), head.lastIndexOf("?"), head.lastIndexOf("!"));
    t = end > 0 ? head.slice(0, end + 1) : head.replace(/\S*$/, "").trim();
  }
  // keep everything up to the last sentence end (. । ? !); anything after it is junk
  const last = Math.max(t.lastIndexOf("."), t.lastIndexOf("।"), t.lastIndexOf("?"), t.lastIndexOf("!"));
  if (last > 0) t = t.slice(0, last + 1);
  // normalise the Hindi/Marathi full stop and stray spaces before it
  t = t.replace(/\s+([।.?!])/g, "$1").trim();
  return dedupeSentences(t, 300);
}

// Small models can get stuck repeating ("धन्यवाद। शुक्रिया। धन्यवाद। ..."). Keep each sentence once and cap the length.
function dedupeSentences(text, maxChars) {
  if (typeof text !== "string") return text;
  const parts = text.match(/[^.।?!]+[.।?!]?/g) || [text];
  const seen = new Set();
  let out = "";
  for (const part of parts) {
    const key = part.trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    if ((out + " " + key).length > maxChars) break;
    out += (out ? " " : "") + key;
  }
  return out.trim();
}

// true when the text is mostly the same few sentences over and over (a model loop, not real speech)
function isLooping(text) {
  if (typeof text !== "string" || text.length < 120) return false;
  const parts = (text.match(/[^.।?!]+[.।?!]?/g) || []).map((p) => p.trim()).filter(Boolean);
  return parts.length >= 8 && new Set(parts).size <= parts.length / 3;
}

function cleanResult(data) {
  if (!data || typeof data !== "object") return data;
  if (isLooping(data.transcript) || isLooping(data.summary)) {
    data.intelligible = false; // treat a runaway loop as "could not hear", so the patient is asked to try again
    data.transcript = "";
    data.summary = "";
    data.possibleCause = null;
    return data;
  }
  data.summary = cleanSentence(data.summary);
  if (data.possibleCause) data.possibleCause = cleanSentence(data.possibleCause) || null;
  return data;
}

// Sends the audio file to Gemini and returns the parsed JSON. Throws an error with a .gemini
// field ({ code, problem, fix }) so callers can print and return something clear.
async function analyzeAudio({ filePath, mimeType, lang }) {
  const cleanMime = cleanMimeType(mimeType);
  const audio = fs.readFileSync(filePath);
  log.step(`Sending ${(audio.length / 1024).toFixed(0)} KB of ${cleanMime} to Gemini (model: ${MODEL})...`);
  const data = await generateJson({
    parts: [
      { inlineData: { mimeType: cleanMime, data: audio.toString("base64") } },
      { text: buildPrompt(lang) },
    ],
    schema: SCHEMA,
  });
  return cleanResult(data);
}

// ---------------------------------------------------------------------------
// Medicines: read the prescription (a photo) or what the patient says the doctor told them
// (a recording). Gemini only copies what is there; it never suggests or changes a medicine.

function buildPrescriptionPrompt(lang, source) {
  const language = LANGUAGE_NAMES[lang] || "English";
  const input =
    source === "image"
      ? "The image is a photo of a doctor's prescription from a government hospital in India. It may be handwritten."
      : "The audio is a patient (or family member) repeating what the doctor told them about their medicines, in Marathi, Hindi, English, or a mix.";
  return `You read prescriptions for patients. ${input}

Return JSON only. Rules:
- Copy ONLY what is written or said. Never invent, add, remove, or change a medicine, dose, or timing.
- Do NOT give medical advice. If something is not written or said, use null (or false).
- readable: false if you cannot read/hear it, or it is not about medicines at all.
- medicines: one item per medicine, in the order given.
  - name: medicine name and strength exactly as written/said, in Latin letters, for example "Paracetamol 500 mg". Keep the form if given (Tab, Syp, Cap).
  - dosage: amount for each time, in ${language}, for example "1 tablet", "5 ml", "half tablet". null if not given.
  - morning / afternoon / night: true when it is taken at that time. Read patterns like 1-0-1 (morning and night), 1-1-1, 0-0-1, OD (once a day: morning unless written for night), BD/BID (morning and night), TDS/TID (all three), HS (night). If no timing is given, all false.
  - food: "before" or "after" food when written (AC = before, PC = after), "with" if with food, otherwise null.
  - days: number of days as a number (1 week = 7), or null.
  - asNeeded: true only for SOS / "only when needed" / "only if fever".
  - notes: other short instructions in ${language} (for example "apply on the skin"), or null.
- transcript: what you read or heard, short, in the original language.`;
}

const PRESCRIPTION_SCHEMA = {
  type: "object",
  properties: {
    readable: { type: "boolean" },
    transcript: { type: "string" },
    medicines: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          dosage: { type: "string", nullable: true },
          morning: { type: "boolean" },
          afternoon: { type: "boolean" },
          night: { type: "boolean" },
          food: { type: "string", enum: ["before", "after", "with"], nullable: true },
          days: { type: "number", nullable: true },
          asNeeded: { type: "boolean" },
          notes: { type: "string", nullable: true },
        },
        required: ["name", "morning", "afternoon", "night", "asNeeded"],
      },
    },
  },
  required: ["readable", "medicines", "transcript"],
};

const clip = (value, max) =>
  typeof value === "string" && value.trim() ? value.replace(/\s+/g, " ").trim().slice(0, max) : null;

// Drops empty rows and caps lengths, so a confused model answer never breaks the table.
function cleanPrescription(data) {
  const medicines = (Array.isArray(data?.medicines) ? data.medicines : [])
    .map((m) => ({
      name: clip(m?.name, 80),
      dosage: clip(m?.dosage, 40),
      morning: m?.morning === true,
      afternoon: m?.afternoon === true,
      night: m?.night === true,
      food: ["before", "after", "with"].includes(m?.food) ? m.food : null,
      days: Number.isFinite(m?.days) && m.days > 0 && m.days <= 365 ? Math.round(m.days) : null,
      asNeeded: m?.asNeeded === true,
      notes: clip(m?.notes, 120),
    }))
    .filter((m) => m.name)
    .slice(0, 20);
  return {
    readable: data?.readable === true && medicines.length > 0,
    transcript: clip(data?.transcript, 600) || "",
    medicines,
  };
}

// source: "image" (prescription photo) or "audio" (patient repeating the doctor's words)
async function analyzePrescription({ filePath, mimeType, lang, source }) {
  const fallback = source === "image" ? "image/jpeg" : "audio/webm";
  const cleanMime = (mimeType || fallback).split(";")[0].trim() || fallback;
  const file = fs.readFileSync(filePath);
  log.step(`Sending ${(file.length / 1024).toFixed(0)} KB ${source} (${cleanMime}) to Gemini for medicines (model: ${MODEL})...`);
  const data = await generateJson({
    parts: [
      { inlineData: { mimeType: cleanMime, data: file.toString("base64") } },
      { text: buildPrescriptionPrompt(lang, source) },
    ],
    schema: PRESCRIPTION_SCHEMA,
    maxOutputTokens: 3000,
  });
  return cleanPrescription(data);
}

module.exports = { cleanSentence, analyzeAudio, analyzePrescription, cleanPrescription, checkGemini, explainGeminiError, geminiConfigured, MODEL };
