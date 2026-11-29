import useSpeechStatus from "../hooks/useSpeechStatus";

// Small pill at the top of the screen: a spinner while Gemini prepares the voice,
// then moving bars while it is speaking. Nothing is shown when the narration is idle.
export default function NarrationStatus({ strings }) {
  const status = useSpeechStatus();
  if (status === "idle") return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="animate-fadeIn pointer-events-none fixed top-4 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2.5 rounded-full border border-emerald-400/40 bg-neutral-900/90 px-4 py-2 text-sm font-medium text-emerald-200 shadow-lg backdrop-blur"
    >
      {status === "loading" ? (
        <>
          <span
            className="h-4 w-4 animate-spin rounded-full border-2 border-emerald-300/30 border-t-emerald-300"
            aria-hidden="true"
          />
          {strings.voiceLoading}
        </>
      ) : (
        <>
          <span className="flex h-4 items-center gap-[3px]" aria-hidden="true">
            {[0, 1, 2, 3].map((i) => (
              <span
                key={i}
                className="wave-bar w-[3px] rounded-full bg-emerald-300"
                style={{ height: 14, animationDuration: `${0.6 + i * 0.12}s`, animationDelay: `${-i * 0.15}s` }}
              />
            ))}
          </span>
          {strings.voicePlaying}
        </>
      )}
    </div>
  );
}
