import { useState, useRef, useCallback } from 'react';
import { api } from '../services/api';

/**
 * Hook to consume the AI suggestion SSE stream.
 * Returns { streaming, progress, suggestions, start, stop }
 */
export function useSSE(onDone) {
  const [streaming, setStreaming] = useState(false);
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const [streamedSuggestions, setStreamedSuggestions] = useState([]);
  const esRef = useRef(null);

  const stop = useCallback(() => {
    if (esRef.current) {
      esRef.current.close();
      esRef.current = null;
    }
    setStreaming(false);
  }, []);

  const start = useCallback((horizon = 15) => {
    stop();
    setStreamedSuggestions([]);
    setProgress({ current: 0, total: 0 });
    setStreaming(true);

    const es = new EventSource(api.streamSuggestionsUrl(horizon));
    esRef.current = es;

    es.onmessage = (e) => {
      try {
        const data = JSON.parse(e.data);
        if (data.event === 'start') {
          setProgress({ current: 0, total: data.total });
        } else if (data.event === 'suggestion') {
          setProgress({ current: data.index, total: data.total });
          setStreamedSuggestions(prev => [...prev, data]);
        } else if (data.event === 'done') {
          setStreaming(false);
          es.close();
          esRef.current = null;
          if (onDone) onDone();
        } else if (data.error) {
          console.error('SSE error:', data.error);
          stop();
        }
      } catch (err) {
        console.error('SSE parse error', err);
      }
    };

    es.onerror = () => {
      stop();
    };
  }, [stop, onDone]);

  return { streaming, progress, streamedSuggestions, start, stop };
}

