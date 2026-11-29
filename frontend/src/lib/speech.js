// Reads text aloud.
//
// Hindi and Marathi: the backend generates natural speech with Gemini text-to-speech (/api/tts).
// Phones often have no Marathi voice installed, so the phone's own voice is a poor choice there.
// English: the phone's built-in voice (it already sounds fine and costs nothing).
//
// If the server voice is unavailable for any reason (no key, quota used up, offline, frontend-only
// deploy) the phone's own voice is used instead, so the patient always hears something.
import { fetchSpeech } from "./api";

const VOICE_LANG = { mr: "mr-IN", hi: "hi-IN", en: "en-IN" };
const SERVER_LANGS = new Set(["hi", "mr"]);

const PLAYBACK_RATE = 0.95; // a touch slower, easier for elderly listeners
const BROWSER_RATE = 0.9;
const FETCH_TIMEOUT_MS = 40000; // the server may retry an overloaded model, so give it time
const SERVER_RETRY_AFTER_MS = 15000; // after a hard server failure, use the phone's voice briefly
// Errors that mean "try again" rather than "the server voice is down"
const TRANSIENT_CODES = new Set(["TTS_FAILED", "TTS_RATE_LIMIT", "TTS_EMPTY", "SERVER_ERROR"]);
const MAX_CACHED_CLIPS = 60;

// One shared audio element. Mobile browsers only let an element play after a tap has "unlocked" it,
// and the narration starts seconds after the last tap, so the same element is reused for every clip.
const player = typeof Audio !== "undefined" ? new Audio() : null;
if (player) player.defaultPlaybackRate = PLAYBACK_RATE;

let epoch = 0; // bumped on every stop, so clips from before the stop never start
let chain = Promise.resolve(); // clips play one after another
let finishCurrent = null; // ends the clip that is playing right now
let serverBlockedUntil = 0;

// What the narration is doing right now, so the screen can show it:
// "idle" | "loading" (waiting for Gemini to make the audio) | "playing"
let status = "idle";
let pending = 0; // sentences queued or playing
const listeners = new Set();
function setStatus(next) {
  if (status === next) return;
  status = next;
  listeners.forEach((listener) => listener());
}
export const getSpeechStatus = () => status;
export function subscribeSpeech(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
let unlocked = false;
const clips = new Map(); // "lang|text" -> Promise<Blob>

function canUseServerVoice(lang) {
  return Boolean(player) && SERVER_LANGS.has(lang) && Date.now() >= serverBlockedUntil;
}

// Downloads (or reuses) the audio for one sentence.
function loadClip(text, lang, persist) {
  const key = `${lang}|${text}`;
  const existing = clips.get(key);
  if (existing) return existing;

  const attempt = () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    return fetchSpeech(text, lang, persist, controller.signal).finally(() => clearTimeout(timer));
  };
  // One quiet retry: Gemini is sometimes busy for a second or two.
  const promise = attempt().catch((error) => {
    if (error && TRANSIENT_CODES.has(error.code)) return attempt();
    throw error;
  });
  promise.catch(() => clips.delete(key)); // never remember a failure
  clips.set(key, promise);
  if (clips.size > MAX_CACHED_CLIPS) clips.delete(clips.keys().next().value);
  return promise;
}

function playClip(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const done = (error) => {
      player.onended = null;
      player.onerror = null;
      finishCurrent = null;
      URL.revokeObjectURL(url);
      if (error) reject(error);
      else resolve();
    };
    finishCurrent = () => done();
    player.onended = () => done();
    player.onerror = () => done(new Error("The audio could not be played."));
    player.src = url;
    player.playbackRate = PLAYBACK_RATE;
    player.play().catch(done);
  });
}

// Picks the best voice the phone has. A missing Marathi voice falls back to a Hindi one:
// both use Devanagari, and that reads far better than the default English voice.
function pickBrowserVoice(lang) {
  const tag = VOICE_LANG[lang] || "en-IN";
  const voices = window.speechSynthesis.getVoices();
  const find = (prefix) =>
    voices.find((v) => v.lang.replace("_", "-").toLowerCase().startsWith(prefix.toLowerCase()));

  const match = find(tag) || find(tag.slice(0, 2));
  if (match) return { voice: match, tag };
  if (lang === "mr") {
    const hindi = find("hi");
    if (hindi) return { voice: hindi, tag: "hi-IN" };
  }
  return { voice: null, tag };
}

function speakWithBrowserVoice(text, lang) {
  return new Promise((resolve) => {
    if (!("speechSynthesis" in window)) return resolve();

    const { voice, tag } = pickBrowserVoice(lang);
    // Never read Hindi or Marathi text with an English voice: it spells out the words as gibberish.
    // Better to stay silent (the text is on screen) than to say nonsense.
    if (!voice && (lang === "hi" || lang === "mr")) {
      console.warn("No Hindi/Marathi voice on this device and Gemini voice is unavailable, so nothing is spoken.");
      return resolve();
    }
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = tag;
    utterance.rate = BROWSER_RATE;
    if (voice) utterance.voice = voice;

    // Some Android browsers never send the "end" event, so do not wait forever.
    const safety = setTimeout(resolve, Math.max(3000, text.length * 150));
    const finish = () => {
      clearTimeout(safety);
      resolve();
    };
    utterance.onend = finish;
    utterance.onerror = finish;
    window.speechSynthesis.speak(utterance);
  });
}

async function playItem(myEpoch, text, lang, clip) {
  if (myEpoch !== epoch) return;

  if (clip) {
    try {
      setStatus("loading"); // the audio may still be on its way from Gemini
      const blob = await clip;
      if (myEpoch !== epoch) return;
      setStatus("playing");
      await playClip(blob);
      return;
    } catch (error) {
      if (myEpoch !== epoch) return;
      // A blocked autoplay is not the server's fault, and a busy Gemini is only temporary,
      // so only real failures (no backend, no key, no quota) pause the server voice.
      const hard = error && error.name !== "NotAllowedError" && !TRANSIENT_CODES.has(error.code);
      if (hard) serverBlockedUntil = Date.now() + SERVER_RETRY_AFTER_MS;
      console.warn(`Gemini voice failed [${(error && (error.code || error.name)) || "unknown"}]: ${error && error.message}`);
    }
  }

  if (myEpoch !== epoch) return;
  setStatus("playing");
  await speakWithBrowserVoice(text, lang);
}

// queue=false (default): stop whatever is being read and start fresh.
// queue=true: wait for the current sentence to finish, then read this one.
// persist=true: the sentence is fixed text (hospital steps, system messages) and the server may keep
//   its audio so it is instant and free next time. Leave false for anything about the patient.
export function speak(text, lang, queue = false, persist = false) {
  if (!text) return;
  if (!queue) stopSpeaking();

  const myEpoch = epoch;
  const clip = canUseServerVoice(lang) ? loadClip(text, lang, persist) : null;
  if (clip) clip.catch(() => {}); // the failure is handled in playItem

  pending += 1;
  if (clip && status === "idle") setStatus("loading"); // show the spinner straight away
  chain = chain.then(async () => {
    try {
      await playItem(myEpoch, text, lang, clip);
    } finally {
      if (myEpoch === epoch) {
        pending = Math.max(0, pending - 1);
        if (pending === 0) setStatus("idle");
      }
    }
  });
}

// Starts downloading a sentence's audio now so it plays without a gap later.
export function prefetchSpeech(text, lang, persist = false) {
  if (!text || !canUseServerVoice(lang)) return;
  loadClip(text, lang, persist).catch(() => {});
}

export function stopSpeaking() {
  epoch += 1;
  chain = Promise.resolve();
  pending = 0;
  setStatus("idle");
  if (finishCurrent) finishCurrent();
  if (player) player.pause();
  if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
}

// Call this from a tap handler (for example the microphone button). It plays a silent clip once so
// the browser, especially Safari on iPhone, allows the narration that starts a few seconds later.
export function unlockAudio() {
  if (!player || unlocked) return;
  unlocked = true;

  const samples = 800; // 0.1 s of silence at 8 kHz
  const buffer = new ArrayBuffer(44 + samples * 2);
  const view = new DataView(buffer);
  const text = (offset, value) => [...value].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, 36 + samples * 2, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, 8000, true);
  view.setUint32(28, 16000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, samples * 2, true);

  const url = URL.createObjectURL(new Blob([buffer], { type: "audio/wav" }));
  player.src = url;
  player
    .play()
    .then(() => player.pause())
    .catch(() => {
      unlocked = false; // try again on the next tap
    })
    .finally(() => URL.revokeObjectURL(url));
}
