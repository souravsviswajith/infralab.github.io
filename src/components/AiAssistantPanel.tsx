import React, { useRef, useState } from 'react';
import { Mic, MicOff, Send } from 'lucide-react';

interface CitationItem {
  kind: 'web' | 'maps';
  title: string;
  uri: string;
  snippets?: string[];
}

interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  modelUsed?: string;
  citations?: CitationItem[];
}

export const AiAssistantPanel: React.FC = () => {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'model',
      text: 'Ask about your active InfraLab topology, troubleshooting steps, cloud architecture references (Google Search), or regional cloud data-center proximity (Google Maps).',
    },
  ]);
  const [input, setInput] = useState('');
  const [model, setModel] = useState<
    'gemini-4-hydrogen' | 'gemini-3.1-flash-lite' | 'gemini-4-neon' | 'gemini-4-carbon'
  >('gemini-4-hydrogen');
  const [persona, setPersona] = useState<'architect' | 'secops' | 'devops' | 'instructor'>(
    'architect'
  );
  const [groundingMode, setGroundingMode] = useState<'none' | 'search' | 'maps'>('none');
  const [userLocation, setUserLocation] = useState<{ latitude: number; longitude: number } | null>(
    null
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const handleCaptureLocation = () => {
    if (!navigator.geolocation) {
      setError('Browser geolocation is unavailable.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserLocation({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
        });
        setError(null);
      },
      (err) => {
        setError(`Geolocation permission error: ${err.message}`);
      }
    );
  };

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const prompt = input.trim();
    if (!prompt || loading) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: prompt,
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setLoading(true);
    setError(null);

    try {
      const apiMessages = nextHistory
        .filter((m) => m.id !== 'welcome')
        .map((m) => ({ role: m.role, text: m.text }));

      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: apiMessages,
          model,
          persona,
          groundingMode,
          includeSimulationContext: true,
          userLocation: userLocation ?? undefined,
        }),
      });
      const data = (await res.json()) as {
        model?: string;
        text?: string;
        citations?: CitationItem[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `m-${Date.now()}`,
          role: 'model',
          text: data.text || '(No text returned)',
          modelUsed: data.model,
          citations: data.citations ?? [],
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach AI assistant.');
    } finally {
      setLoading(false);
    }
  };

  const toggleRecording = async () => {
    if (recording && recorderRef.current) {
      recorderRef.current.stop();
      setRecording(false);
      return;
    }

    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
      const recorder = new MediaRecorder(stream, { mimeType });
      chunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: mimeType });
        const reader = new FileReader();
        reader.onloadend = async () => {
          const dataUrl = String(reader.result || '');
          const base64 = dataUrl.split(',')[1];
          if (!base64) return;
          setLoading(true);
          try {
            const res = await fetch('/api/ai/transcribe', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ audioBase64: base64, mimeType }),
            });
            const data = (await res.json()) as { transcript?: string; error?: string };
            if (!res.ok) throw new Error(data.error || 'Transcription failed');
            if (data.transcript) {
              setInput((prev) => (prev ? `${prev} ${data.transcript}` : data.transcript!));
            }
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Audio transcription failed.');
          } finally {
            setLoading(false);
          }
        };
        reader.readAsDataURL(blob);
      };

      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Microphone access is required for voice dictation.'
      );
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Engineering Mentor & Grounded Assistant
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Context-aware troubleshooting with multi-turn memory, Search/Maps grounding, and voice
            dictation.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            aria-label="Persona"
            value={persona}
            onChange={(e) =>
              setPersona(e.target.value as 'architect' | 'secops' | 'devops' | 'instructor')
            }
            className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
          >
            <option value="architect">Cloud Architect</option>
            <option value="secops">SecOps Analyst</option>
            <option value="devops">DevOps Engineer</option>
            <option value="instructor">Lab Instructor</option>
          </select>

          <select
            aria-label="Model"
            value={model}
            disabled={groundingMode !== 'none'}
            onChange={(e) =>
              setModel(
                e.target.value as
                  | 'gemini-4-hydrogen'
                  | 'gemini-3.1-flash-lite'
                  | 'gemini-4-neon'
                  | 'gemini-4-carbon'
              )
            }
            className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent disabled:opacity-50"
          >
            <option value="gemini-4-hydrogen">Gemini 4 Hydrogen</option>
            <option value="gemini-3.1-flash-lite">Gemini 3.1 Flash Lite</option>
            <option value="gemini-4-neon">Gemini 4 Neon (Paid Key)</option>
            <option value="gemini-4-carbon">Gemini 4 Carbon (Paid Key)</option>
          </select>

          <select
            aria-label="Grounding Mode"
            value={groundingMode}
            onChange={(e) => setGroundingMode(e.target.value as 'none' | 'search' | 'maps')}
            className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
          >
            <option value="none">Simulation Context</option>
            <option value="search">Google Search Grounding</option>
            <option value="maps">Google Maps Grounding</option>
          </select>

          {groundingMode === 'maps' && (
            <button
              type="button"
              onClick={handleCaptureLocation}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              {userLocation
                ? `Location ${userLocation.latitude.toFixed(2)}, ${userLocation.longitude.toFixed(2)}`
                : 'Use My Location'}
            </button>
          )}
        </div>
      </div>

      <div className="space-y-3 max-h-[340px] overflow-y-auto pr-1 border-t border-b border-slate-200 dark:border-slate-800 py-4">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`p-3.5 rounded-lg text-xs leading-relaxed space-y-2 ${
              msg.role === 'user'
                ? 'bg-cyan-600/10 border border-cyan-500/30 ml-8'
                : 'bg-slate-100 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 mr-8'
            }`}
          >
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <span className="font-semibold">
                {msg.role === 'user' ? 'Engineer' : 'InfraLab Assistant'}
              </span>
              {msg.modelUsed && <span className="font-mono">{msg.modelUsed}</span>}
            </div>
            <div className="whitespace-pre-wrap text-slate-900 dark:text-slate-100">{msg.text}</div>

            {msg.citations && msg.citations.length > 0 && (
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1">
                <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                  Sources & Grounding Links
                </div>
                <ul className="space-y-1">
                  {msg.citations.map((cit, idx) => (
                    <li key={`${cit.uri}-${idx}`} className="text-[11px]">
                      <a
                        href={cit.uri}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-cyan-600 dark:text-cyan-400 underline hover:opacity-80"
                      >
                        {cit.kind === 'maps' ? '[Maps] ' : '[Web] '}
                        {cit.title}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ))}
      </div>

      {error && (
        <div className="p-3 rounded-lg border border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300 text-xs">
          {error}
        </div>
      )}

      <form onSubmit={handleSend} className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => void toggleRecording()}
          title={recording ? 'Stop recording' : 'Voice dictation'}
          className={`p-2.5 rounded-lg border whitespace-nowrap shrink-0 ${
            recording
              ? 'border-rose-500 bg-rose-600 text-white'
              : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          {recording ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
        </button>

        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask for root-cause analysis, CLI commands, or Google Search/Maps grounded guidance..."
          className="flex-1 px-3.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
        />

        <button
          type="submit"
          disabled={loading || !input.trim()}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white whitespace-nowrap shrink-0"
        >
          <Send className="w-3.5 h-3.5" />
          <span>{loading ? 'Working...' : 'Send'}</span>
        </button>
      </form>
    </div>
  );
};
