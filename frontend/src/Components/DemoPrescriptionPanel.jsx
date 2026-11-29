import { useEffect, useRef, useState } from "react";
import { DEMO_PRESCRIPTION_SRC } from "../config";

// Demo mode (no Gemini key) version of the medicine question: shows the reference prescription
// photo, or lets the user upload their own. Like the voice DemoPanel, "Analyse" never sends
// anything to the server: MedicineModule shows the predefined result from lib/demoMedicines.js.
export default function DemoPrescriptionPanel({ strings, onAnalyse }) {
  const [upload, setUpload] = useState(null); // { file, url }
  const [demoMissing, setDemoMissing] = useState(false);
  const inputRef = useRef(null);

  // Free the temporary URL of an uploaded photo when it is replaced or the panel closes
  useEffect(() => {
    return () => {
      if (upload) URL.revokeObjectURL(upload.url);
    };
  }, [upload]);

  function handleFile(event) {
    const file = event.target.files?.[0];
    event.target.value = ""; // allows choosing the same photo again
    if (!file) return;
    setUpload({ file, url: URL.createObjectURL(file) });
  }

  const usingUpload = Boolean(upload);
  const src = usingUpload ? upload.url : DEMO_PRESCRIPTION_SRC;
  const showMissing = !usingUpload && demoMissing;

  return (
    <div className="animate-fadeIn w-full rounded-3xl border border-white/10 bg-white/[0.04] p-4 text-left">
      <p className="text-base font-semibold text-white">{strings.medDemoTitle}</p>
      <p className="mt-0.5 text-sm text-neutral-400">{strings.medDemoSubtitle}</p>

      <div className="mt-4">
        {showMissing ? (
          <div className="rounded-2xl border border-dashed border-white/15 px-3 py-3 text-sm text-neutral-400">
            <p>{strings.medDemoMissing}</p>
            <p className="mt-1 break-all text-xs text-neutral-500">frontend/public/demo/demo-prescription.jpg</p>
          </div>
        ) : (
          <img
            key={src}
            src={src}
            alt={strings.medPhotoAlt}
            onError={() => !usingUpload && setDemoMissing(true)}
            className="max-h-64 w-full rounded-2xl bg-white object-contain ring-1 ring-white/10"
          />
        )}
      </div>

      {usingUpload && (
        <div className="mt-3 flex items-center justify-between gap-3 text-xs text-neutral-400">
          <span className="truncate">{upload.file.name}</span>
          <button
            type="button"
            onClick={() => setUpload(null)}
            className="shrink-0 underline underline-offset-4 hover:text-neutral-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70"
          >
            {strings.demoUseSample}
          </button>
        </div>
      )}

      <input ref={inputRef} type="file" accept="image/*" onChange={handleFile} className="hidden" />

      <div className="mt-4 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="h-11 rounded-full border border-white/15 bg-white/[0.04] px-3 text-sm font-semibold text-neutral-100 transition hover:bg-white/[0.08] active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70"
        >
          {usingUpload ? strings.uploadChange : strings.medUploadPhoto}
        </button>
        <button
          type="button"
          disabled={showMissing}
          onClick={() => onAnalyse({ file: usingUpload ? upload.file : null })}
          className="h-11 rounded-full bg-emerald-500 px-3 text-sm font-semibold text-emerald-950 transition hover:bg-emerald-400 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
        >
          {strings.medAnalyse}
        </button>
      </div>
    </div>
  );
}
