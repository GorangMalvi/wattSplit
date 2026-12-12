import { Button } from '@/components/ui';
import { useEffect, useRef, useState } from 'react';
import { useHouseholdApi } from '../householdApi';
import { today } from '../format';

const MAX_SECONDS = 15;
const MIN_SECONDS = 1;

// What the browser can record, in the order 60db prefers (Android/Chrome give
// WebM, iPhones MP4).
const recordingType = () =>
  ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].find((t) =>
    window.MediaRecorder?.isTypeSupported?.(t)
  ) || '';

export const canRecord = () =>
  typeof window !== 'undefined' &&
  Boolean(window.MediaRecorder && navigator.mediaDevices?.getUserMedia);

const micError = (err) =>
  err?.name === 'NotAllowedError' || err?.name === 'SecurityError'
    ? 'Allow microphone access to add payments by voice.'
    : err?.name === 'NotFoundError'
      ? 'No microphone found.'
      : 'Couldn’t start the microphone.';

function MicIcon({ className }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className} aria-hidden="true">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" strokeLinecap="round" />
    </svg>
  );
}

// "Say it": records up to 15 s, sends it, and hands back the draft payment
// (onDraft). Saving stays with the form, so the person checks it first.
function VoicePaymentButton({ onDraft, disabled }) {
  const { voicePayment } = useHouseholdApi();
  const [state, setState] = useState('idle');
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState(null);
  const operation = useRef(null);

  const releaseRecording = (recording) => {
    clearInterval(recording.timer);
    recording.stream?.getTracks().forEach((track) => track.stop());
  };

  useEffect(() => () => {
    const recording = operation.current;
    if (!recording) return;
    operation.current = null;
    recording.controller.abort();
    if (recording.recorder?.state === 'recording') recording.recorder.stop();
    releaseRecording(recording);
  }, []);

  const finish = (recording) => {
    if (operation.current !== recording) return;
    operation.current = null;
    setState('idle');
  };

  const start = async () => {
    if (operation.current || disabled) return;
    const recording = { controller: new AbortController() };
    operation.current = recording;
    const { signal } = recording.controller;
    setError(null);
    setState('requesting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recording.stream = stream;
      if (signal.aborted) {
        releaseRecording(recording);
        return;
      }

      const type = recordingType();
      const recorder = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      recording.recorder = recorder;
      const chunks = [];
      const startedAt = Date.now();

      recorder.ondataavailable = ({ data }) => {
        if (!signal.aborted && data.size) chunks.push(data);
      };
      recorder.onerror = () => {
        releaseRecording(recording);
        if (operation.current === recording) {
          setError('The recording stopped. Try again or enter the payment manually.');
          finish(recording);
        }
      };
      recorder.onstop = async () => {
        releaseRecording(recording);
        if (operation.current !== recording) return;
        if (Date.now() - startedAt < MIN_SECONDS * 1000) {
          setError('That was too short. Tap the mic, say the payment, then tap Stop.');
          finish(recording);
          return;
        }

        setState('sending');
        try {
          const blob = new Blob(chunks, { type: recorder.mimeType || type || 'audio/webm' });
          const draft = await voicePayment(blob, today(), signal);
          if (!signal.aborted) onDraft(draft);
        } catch (err) {
          if (!signal.aborted) setError(err.message);
        } finally {
          finish(recording);
        }
      };

      recorder.start();
      setSeconds(0);
      setState('recording');
      recording.timer = setInterval(() => {
        const elapsed = (Date.now() - startedAt) / 1000;
        setSeconds(Math.floor(elapsed));
        if (elapsed >= MAX_SECONDS && recorder.state === 'recording') recorder.stop();
      }, 250);
    } catch (err) {
      releaseRecording(recording);
      if (!signal.aborted) setError(micError(err));
      finish(recording);
    }
  };

  const stop = () => {
    const recorder = operation.current?.recorder;
    if (recorder?.state === 'recording') recorder.stop();
  };

  return (
    <div className="space-y-2">
      {state === 'recording' ? (
        <div className="flex flex-wrap items-center gap-3 rounded-md border border-destructive/25 bg-destructive/5 px-3 py-2">
          <span className="relative flex h-3 w-3">
            <span className="absolute inline-flex h-full w-full motion-safe:animate-ping rounded-full bg-destructive/60 opacity-75" />
            <span className="relative inline-flex h-3 w-3 rounded-full bg-destructive" />
          </span>
          <span className="text-sm font-medium text-destructive tabular-nums">
            Listening… 0:{String(seconds).padStart(2, '0')}
          </span>
          <Button variant="destructive" type="button" onClick={stop} className="ml-auto">
            Stop
          </Button>
        </div>
      ) : (
        <Button variant="secondary"
          type="button"
          onClick={start}
          disabled={disabled || state !== 'idle'}
        >
          <MicIcon className="h-4 w-4" />
          {state === 'sending' ? 'Understanding…' : 'Say it'}
        </Button>
      )}
      {state === 'recording' && (
        <p className="text-xs text-muted-foreground">
          e.g. “500 rupees yesterday, DG” or “kal dedh hazaar ka recharge kiya”
        </p>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  );
}

export default VoicePaymentButton;
