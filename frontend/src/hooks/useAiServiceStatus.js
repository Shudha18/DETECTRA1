import { useState, useEffect, useCallback, useRef } from 'react';

/**
 * Probe the Python AI service health endpoints directly (browser -> localhost:5001),
 * the same pattern used by SuperAdminDashboard. Returns the truthful service state:
 * 'unknown' | 'online' | 'degraded' | 'offline'. Never fabricates availability.
 */
export default function useAiServiceStatus({ autoStart = true } = {}) {
  const [state, setState] = useState('unknown');
  const [checking, setChecking] = useState(false);
  const mountedRef = useRef(true);

  const check = useCallback(async () => {
    const aiUrl = process.env.REACT_APP_AI_SERVICE_URL || 'http://localhost:5001';
    setChecking(true);
    try {
      const healthRes = await fetch(`${aiUrl}/health`);
      const healthBody = await healthRes.json().catch(() => null);
      if (!healthRes.ok || !healthBody || healthBody.status !== 'ok') {
        setState('offline');
        return;
      }

      let processOk = true;
      let modelsLoaded = true;
      try {
        const processRes = await fetch(`${aiUrl}/api/process/health`);
        const processBody = await processRes.json().catch(() => null);
        processOk = processRes.ok && processBody && processBody.status === 'ok';
        if (processBody && processBody.models_loaded != null) {
          modelsLoaded = Boolean(processBody.models_loaded);
        }
      } catch {
        processOk = false;
      }

      setState(processOk && modelsLoaded ? 'online' : 'degraded');
    } catch {
      setState('offline');
    } finally {
      if (mountedRef.current) setChecking(false);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    if (autoStart) check();
    return () => {
      mountedRef.current = false;
    };
  }, [check, autoStart]);

  return { state, checking, check };
}