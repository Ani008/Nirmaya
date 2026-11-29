import { speak } from "../lib/speech";
import { FOOD_LABEL, daysText, localDigits, timesOf, timetableSpeech } from "../lib/medicines";

// Medicine timetable: Sr | Medicine | Dosage | When | Days.
// Built from the medicines Gemini read off the prescription (nothing is added or changed here).

export default function MedicineTimetable({ medicines, disclaimer, strings, lang }) {
  return (
    <div className="animate-fadeIn mt-5 w-full text-left">
      <p className="text-xl font-bold text-emerald-300">📋 {strings.medTimetableTitle}</p>

      <div className="no-scrollbar mt-3 overflow-x-auto rounded-2xl ring-1 ring-white/10">
        <table className="w-full min-w-[22rem] border-collapse text-sm">
          <thead>
            <tr className="bg-[#00574f] text-left text-emerald-100">
              <th className="px-2 py-2.5 font-semibold">{strings.medColSr}</th>
              <th className="px-2 py-2.5 font-semibold">{strings.medColName}</th>
              <th className="px-2 py-2.5 font-semibold">{strings.medColDosage}</th>
              <th className="px-2 py-2.5 font-semibold">{strings.medColWhen}</th>
              <th className="px-2 py-2.5 font-semibold">{strings.medColDays}</th>
            </tr>
          </thead>
          <tbody>
            {medicines.map((m, i) => {
              const times = timesOf(m, strings);
              return (
                <tr key={i} className={i % 2 ? "bg-white/[0.03]" : "bg-white/[0.07]"}>
                  <td className="px-2 py-3 align-top text-neutral-400">{localDigits(i + 1, lang)}</td>
                  <td className="px-2 py-3 align-top font-semibold text-white">
                    {m.name}
                    {m.notes && <p className="mt-1 text-xs font-normal text-neutral-400">{m.notes}</p>}
                  </td>
                  <td className="px-2 py-3 align-top text-neutral-200">{m.dosage || "—"}</td>
                  <td className="px-2 py-3 align-top text-neutral-200">
                    {times.length > 0 ? (
                      <div className="flex flex-col gap-1">
                        {times.map((t) => (
                          <span key={t.key} className="whitespace-nowrap">
                            {t.icon} {t.text}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span>{m.asNeeded ? strings.medAsNeeded : strings.medAsAdvised}</span>
                    )}
                    {times.length > 0 && m.asNeeded && (
                      <p className="mt-1 text-xs text-amber-300">{strings.medAsNeeded}</p>
                    )}
                    {m.food && (
                      <p className="mt-1 text-xs text-emerald-300">🍽️ {strings[FOOD_LABEL[m.food]]}</p>
                    )}
                  </td>
                  <td className="px-2 py-3 align-top whitespace-nowrap text-neutral-200">
                    {daysText(m, strings, lang)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {disclaimer && <p className="mt-3 text-base text-neutral-400">{disclaimer}</p>}

      <button
        type="button"
        onClick={() => speak(timetableSpeech(medicines, strings, lang), lang)}
        className="mt-4 h-12 w-full rounded-2xl border-2 border-emerald-400 text-lg font-semibold text-emerald-300 transition hover:bg-emerald-500/15 active:scale-95"
      >
        🔊 {strings.speakAgain}
      </button>
    </div>
  );
}
