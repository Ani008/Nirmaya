import { useSyncExternalStore } from "react";
import { subscribeSpeech, getSpeechStatus } from "../lib/speech";

// "idle" | "loading" | "playing"
export default function useSpeechStatus() {
  return useSyncExternalStore(subscribeSpeech, getSpeechStatus, () => "idle");
}
