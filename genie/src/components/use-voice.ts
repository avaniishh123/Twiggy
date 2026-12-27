"use client";
import { useCallback, useEffect, useRef, useState } from "react";

/** The browser's own speech recognition. TypeScript has no types for it. */
interface Recognition extends EventTarget {
  lang: string; interimResults: boolean; continuous: boolean;
  start(): void; stop(): void; abort(): void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}
type Maker = new () => Recognition;
const maker = () => (window as unknown as { SpeechRecognition?: Maker; webkitSpeechRecognition?: Maker }).SpeechRecognition
  ?? (window as unknown as { webkitSpeechRecognition?: Maker }).webkitSpeechRecognition;

/** Speech becomes text in the message box. The user still sends it, so a misheard "yes" never orders anything. */
export function useListening(onText: (text: string) => void, onProblem: (message: string) => void) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const current = useRef<Recognition | null>(null);
  useEffect(() => {
    setSupported(Boolean(maker()));
    return () => current.current?.abort();
  }, []);
  const toggle = useCallback(() => {
    if (current.current) return current.current.stop();
    const Maker = maker();
    if (!Maker) return;
    speechSynthesis?.cancel();
    const r = (current.current = new Maker());
    r.lang = localStorage.getItem("twiggy-voice-language") ?? "en-IN";
    r.interimResults = true;
    r.onresult = (e) => onText(Array.from(e.results, (x) => x[0]!.transcript).join(" ").trim());
    r.onerror = ({ error }) => {
      if (error === "not-allowed" || error === "service-not-allowed") onProblem("Allow the microphone in your browser, or type instead.");
      else if (error !== "aborted" && error !== "no-speech") onProblem("I couldn't hear that. Try again, or type instead.");
    };
    r.onend = () => { current.current = null; setListening(false); };
    try {
      r.start();
      setListening(true);
    } catch {
      current.current = null;
    }
  }, [onText, onProblem]);
  return { supported, listening, toggle };
}

export const readsAloud = () => localStorage.getItem("twiggy-read-aloud") === "true";
export function speak(text: string) {
  if (!("speechSynthesis" in window) || !text.trim()) return;
  speechSynthesis.cancel();
  const words = new SpeechSynthesisUtterance(text.replace(/[*_#]/g, "").replace(/₹\s?/g, "rupees ").slice(0, 600));
  words.lang = localStorage.getItem("twiggy-voice-language") ?? "en-IN";
  speechSynthesis.speak(words);
}
