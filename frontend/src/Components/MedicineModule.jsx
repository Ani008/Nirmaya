import { useEffect, useRef, useState } from "react";
import ChatBubble from "./ChatBubble";
import ProcessingStatus from "./ProcessingStatus";
import StepCards from "./StepCards";
import SoundWave from "./SoundWave";
import MedicineTimetable from "./MedicineTimetable";
import DemoPrescriptionPanel from "./DemoPrescriptionPanel";
import { localDigits, timetableSpeech } from "../lib/medicines";
import useRecorder from "../hooks/useRecorder";
import { sendMedicines } from "../lib/api";
import { getDemoMedicineResponse } from "../lib/demoMedicines";
import { DEMO_PRESCRIPTION_SRC } from "../config";
import { speak, stopSpeaking, unlockAudio } from "../lib/speech";

// Medicine walkthrough, shown after the last hospital step (live Gemini mode only).
//
//   ask         "Speak what the doctor said" or "Add prescription photo" (or "No medicines")
//   listening   recording the doctor's instructions; tap again to stop
//   processing  Gemini reads the medicines (same spinner as the main flow)
//   steps       4-5 pharmacy step cards from hospital-rules.json ("medicineSteps")
//   done        the steps stay, and the medicine timetable appears below them
//   skipped     patient said there are no medicines
//
// Props:
//   strings, lang   UI text and language of this conversation
//   onBusyChange    (busy) => void, true while recording/processing so the main mic stays off
//   onGrow          () => void, called when content is added so the chat can scroll down
//   demo            true in "Demo recording" mode (no Gemini key): the ask stage shows the reference
//                   prescription photo instead, and the predefined result from lib/demoMedicines.js
//                   is shown after the usual processing animation. Nothing is sent to the server.

const STEP_MS = 1600; // processing text changes every STEP_MS
const DEMO_THINK_MS = 3600; // demo mode: how long the processing animation runs before the result
const MAX_IMAGE_SIDE = 1600; // phone photos are resized before upload (smaller + faster for Gemini)

// Shrinks a large photo to a JPEG. Falls back to the original file if the browser can't decode it (e.g. HEIC).
async function resizeImage(file) {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size < 1.5 * 1024 * 1024) return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    return blob || file;
  } catch {
    return file;
  }
}

function MicIcon({ className }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0" />
      <path d="M12 18v3" />
    </svg>
  );
}

function CameraIcon({ className }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.6l1.4-2h5l1.4 2h1.6A2.5 2.5 0 0 1 20 8.5v9a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5z" />
      <circle cx="12" cy="13" r="3.5" />
    </svg>
  );
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export default function MedicineModule({ strings, lang, onBusyChange, onGrow, demo = false }) {
  const [stage, setStage] = useState("ask");
  const [step, setStep] = useState(0); // processing text index
  const [error, setError] = useState(null);
  const [photoUrl, setPhotoUrl] = useState(null);
  const [result, setResult] = useState(null); // backend response with status "ok"
  const { start, stop } = useRecorder();
  const fileRef = useRef(null);
  const onGrowRef = useRef(onGrow);
  const onBusyRef = useRef(onBusyChange);
  onGrowRef.current = onGrow;
  onBusyRef.current = onBusyChange;

  // Read the question aloud once, after "All steps done!" finishes
  useEffect(() => {
    speak(demo ? strings.medDemoAsk : strings.medAsk, lang, true, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    onBusyRef.current?.(stage === "listening" || stage === "processing");
  }, [stage]);

  // Release the busy lock if the module disappears (for example "New" in the menu)
  useEffect(() => () => onBusyRef.current?.(false), []);

  useEffect(() => {
    onGrowRef.current?.();
  }, [stage, error, photoUrl]);

  useEffect(() => {
    if (stage !== "processing" || step >= strings.medProcessing.length - 1) return;
    const timer = setTimeout(() => setStep((s) => s + 1), STEP_MS);
    return () => clearTimeout(timer);
  }, [stage, step, strings.medProcessing.length]);

  // The photo preview URL is freed when replaced or when the module goes away
  useEffect(() => () => photoUrl?.startsWith("blob:") && URL.revokeObjectURL(photoUrl), [photoUrl]);

  // Shows a /api/medicines style reply (live from the backend, or the predefined demo one).
  function showMedicineResult(data) {
    if (data.status !== "ok") {
      setError(data.message);
      speak(data.message, lang, false, true);
      setStage("ask");
      return;
    }
    setResult(data);
    setStage("steps");
    speak(strings.medFound.replace("{count}", localDigits(data.medicines.length, lang)), lang);
    // the first step card is read by handleActiveChange, queued after this sentence
  }

  // Demo mode: same "Reading your prescription…" animation, then the predefined medicines.
  // The sample photo and any uploaded photo both get this same answer.
  async function handleDemoAnalyse({ file }) {
    stopSpeaking();
    unlockAudio();
    setError(null);
    setPhotoUrl(file ? URL.createObjectURL(file) : DEMO_PRESCRIPTION_SRC);
    setStep(0);
    setStage("processing");
    await sleep(DEMO_THINK_MS);
    showMedicineResult(getDemoMedicineResponse(lang));
  }

  async function submit({ image, audio }) {
    setError(null);
    setStep(0);
    setStage("processing");
    try {
      const data = await sendMedicines({ image, audio, lang });
      showMedicineResult(data);
    } catch (err) {
      console.error("Medicine request failed:", err);
      const text =
        err.code === "GEMINI_KEY_NOT_SET" ? strings.keyNotSet : err.code === "NETWORK" ? strings.networkError : strings.serverError;
      setError(text);
      setStage("ask");
    }
  }

  async function handleMic() {
    if (stage === "ask") {
      stopSpeaking();
      unlockAudio();
      setError(null);
      try {
        await start();
        setStage("listening");
      } catch (err) {
        if (err.message === "INSECURE_CONTEXT") setError(strings.micInsecure);
        else if (err.message === "RECORDING_UNSUPPORTED") setError(strings.micUnsupported);
        else setError(strings.micDenied);
      }
    } else if (stage === "listening") {
      const blob = await stop();
      if (!blob || blob.size === 0) {
        setError(strings.serverError);
        setStage("ask");
        return;
      }
      setPhotoUrl(null);
      submit({ audio: blob });
    }
  }

  function handlePhotoClick() {
    stopSpeaking();
    unlockAudio();
    fileRef.current?.click();
  }

  async function handlePhoto(event) {
    const file = event.target.files?.[0];
    event.target.value = ""; // the same photo can be picked again after an error
    if (!file) return;
    setPhotoUrl(URL.createObjectURL(file));
    const image = await resizeImage(file);
    submit({ image });
  }

  function handleSkip() {
    stopSpeaking();
    setStage("skipped");
    speak(strings.medSkipped, lang, false, true);
  }

  function handleActiveChange(index) {
    if (!result) return;
    if (index === -1) {
      setStage("done");
      speak(timetableSpeech(result.medicines, strings, lang), lang);
    } else {
      speak(result.steps[index], lang, index === 0); // index 0: queue after "N medicines found"
    }
  }

  const askVisible = stage === "ask" || stage === "listening";

  return (
    <div className="animate-fadeIn flex w-full flex-col gap-4">
      {/* Question from the guide */}
      <ChatBubble from="guide">
        <p className="font-semibold">💊 {strings.medTitle}</p>
        <p className="mt-1">{demo ? strings.medDemoAsk : strings.medAsk}</p>
      </ChatBubble>

      {/* What the patient sent */}
      {photoUrl && stage !== "ask" && (
        <div className="animate-fadeIn flex justify-end">
          <img
            src={photoUrl}
            alt={strings.medPhotoAlt}
            className="max-h-56 max-w-[70%] rounded-3xl rounded-br-md object-cover ring-2 ring-emerald-600"
          />
        </div>
      )}
      {result?.source === "audio" && result.transcript && (
        <ChatBubble from="user">{result.transcript}</ChatBubble>
      )}

      {error && <ChatBubble from="guide">{error}</ChatBubble>}

      {demo && stage === "ask" && (
        <div className="animate-fadeIn flex flex-col gap-3">
          <DemoPrescriptionPanel strings={strings} onAnalyse={handleDemoAnalyse} />
          <button
            type="button"
            onClick={handleSkip}
            className="h-10 text-base text-neutral-400 underline-offset-4 hover:underline"
          >
            {strings.medSkip}
          </button>
        </div>
      )}

      {!demo && askVisible && (
        <div className="animate-fadeIn flex flex-col gap-3">
          <button
            type="button"
            onClick={handleMic}
            aria-pressed={stage === "listening"}
            className={[
              "flex h-16 w-full items-center justify-center gap-3 rounded-2xl px-4 text-lg font-semibold text-white transition active:scale-[0.98]",
              stage === "listening"
                ? "bg-emerald-500 ring-4 ring-emerald-300/40"
                : "bg-[#00574f] hover:bg-[#006b61]",
            ].join(" ")}
          >
            {stage === "listening" ? (
              <>
                <span className="flex h-10 w-16 scale-75 items-center justify-center">
                  <SoundWave />
                </span>
                <span className="text-left text-base leading-tight">
                  {strings.medListening}
                  <span className="block text-sm font-normal text-white/80">{strings.medStop}</span>
                </span>
              </>
            ) : (
              <>
                <MicIcon className="h-6 w-6" />
                {error ? strings.medTryAgain : strings.medSpeak}
              </>
            )}
          </button>

          {stage === "ask" && (
            <>
              <button
                type="button"
                onClick={handlePhotoClick}
                className="flex h-16 w-full items-center justify-center gap-3 rounded-2xl border-2 border-emerald-400 px-4 text-lg font-semibold text-emerald-300 transition hover:bg-emerald-500/15 active:scale-[0.98]"
              >
                <CameraIcon className="h-6 w-6" />
                {strings.medPhoto}
              </button>
              <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handlePhoto} />
              <button
                type="button"
                onClick={handleSkip}
                className="h-10 text-base text-neutral-400 underline-offset-4 hover:underline"
              >
                {strings.medSkip}
              </button>
            </>
          )}
        </div>
      )}

      {stage === "processing" && <ProcessingStatus steps={strings.medProcessing} step={step} />}

      {stage === "skipped" && <ChatBubble from="guide">{strings.medSkipped}</ChatBubble>}

      {result && (stage === "steps" || stage === "done") && (
        <div className="animate-fadeIn w-full text-left">
          <p className="text-2xl font-bold text-emerald-300">{result.pharmacy}</p>
          <p className="mt-1 text-lg text-neutral-200">
            {strings.medFound.replace("{count}", localDigits(result.medicines.length, lang))}
          </p>
          <StepCards
            steps={result.steps}
            onActiveChange={handleActiveChange}
            labels={{
              stepOf: strings.stepOf,
              tapToConfirm: strings.tapToConfirm,
              finished: strings.finished,
              allDone: strings.allDone,
            }}
          />
          {stage === "done" && (
            <MedicineTimetable
              medicines={result.medicines}
              disclaimer={result.disclaimer}
              strings={strings}
              lang={lang}
            />
          )}
        </div>
      )}
    </div>
  );
}
