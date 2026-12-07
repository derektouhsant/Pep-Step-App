/**
 * Preview voice is the browser Web Speech API (SpeechRecognition).
 * Audio stays in the browser. iOS and Android should later use
 * @capacitor-community/speech-recognition (SFSpeechRecognizer / Android
 * SpeechRecognizer) so the same text reaches this parser without uploading audio.
 * A server transcript (Whisper or Deepgram) is the fallback if on-device
 * recognition is too unreliable, and that audio would go through an Edge Function.
 */

export function speechSupport() {
  if (typeof window === 'undefined') return false;
  return Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

export function listenOnce({ onPartial, onFinal, onError, onEnd } = {}) {
  const Ctor = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Ctor) {
    onError?.(new Error('Speech recognition is not available'));
    return { stop() {} };
  }
  const rec = new Ctor();
  rec.lang = 'en-US';
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 1;
  let finalText = '';
  rec.onresult = (event) => {
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const piece = event.results[i][0]?.transcript || '';
      if (event.results[i].isFinal) finalText = `${finalText} ${piece}`.trim();
      else interim = `${interim} ${piece}`.trim();
    }
    onPartial?.(`${finalText} ${interim}`.trim());
  };
  rec.onerror = (event) => {
    onError?.(event);
  };
  rec.onend = () => {
    if (finalText) onFinal?.(finalText);
    onEnd?.();
  };
  try {
    rec.start();
  } catch (error) {
    onError?.(error);
  }
  return {
    stop() {
      try {
        rec.stop();
      } catch {
        /* already stopped */
      }
    },
  };
}
