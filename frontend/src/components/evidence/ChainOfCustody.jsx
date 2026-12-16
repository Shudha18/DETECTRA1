import React, { useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import LoadingSpinner from '../common/LoadingSpinner';
import evidenceService from '../../services/evidence.service';
import { custodyEventLabel } from '../../utils/evidenceOptions';
import { formatDateTime, personName } from '../../utils/caseOptions';
import { ShieldCheckIcon, FingerPrintIcon } from '@heroicons/react/24/outline';

const EVENT_TONES = {
  EVIDENCE_REGISTERED: 'border-blue-500/30 bg-blue-500/10 text-blue-300',
  EVIDENCE_RECEIVED: 'border-blue-500/30 bg-blue-500/10 text-blue-300',
  EVIDENCE_TRANSFERRED: 'border-purple-500/30 bg-purple-500/10 text-purple-300',
  EVIDENCE_ACCEPTED: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
  EVIDENCE_RELEASED: 'border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-300',
  EVIDENCE_RETURNED: 'border-cyan-500/30 bg-cyan-500/10 text-cyan-300',
  EVIDENCE_SEALED: 'border-orange-500/30 bg-orange-500/10 text-orange-300',
  EVIDENCE_UNSEALED: 'border-orange-500/30 bg-orange-500/10 text-orange-300',
  EVIDENCE_EXAMINATION_STARTED: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  EVIDENCE_EXAMINATION_COMPLETED: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  EVIDENCE_ARCHIVED: 'border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-300',
  EVIDENCE_INTEGRITY_CHECKED: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
};
const eventTone = (t) => EVENT_TONES[t] || EVENT_TONES.EVIDENCE_REGISTERED;

export default function ChainOfCustody({ evidenceId }) {
  const [events, setEvents] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  const fetchChain = useCallback(async () => {
    setLoading(true);
    try {
      const resp = await evidenceService.getCustody(evidenceId, { limit: 100 });
      const data = resp.data.data;
      setEvents(Array.isArray(data.events) ? data.events : []);
      setTotal(data.total || 0);
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Failed to load chain of custody');
    } finally {
      setLoading(false);
    }
  }, [evidenceId]);

  useEffect(() => {
    fetchChain();
  }, [fetchChain]);

  if (loading) {
    return (
      <div className="flex justify-center py-8">
        <LoadingSpinner message="Loading custody chain..." />
      </div>
    );
  }

  if (events.length === 0) {
    return (
      <div className="detectra-glass-card rounded-xl px-4 py-8 text-center">
        <p className="text-sm text-slate-600 dark:text-slate-400">No custody events recorded.</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-xs text-cyan-300/80">
        <ShieldCheckIcon className="w-4 h-4" aria-hidden="true" />
        <span>
          {total} custody event(s) · tamper-evident hash chain
        </span>
      </div>

      <ol className="relative border-l border-slate-300 dark:border-slate-700 ml-2 space-y-5">
        {events.map((event, i) => (
          <li key={event._id || i} className="ml-6 relative">
            <span
              className={`absolute -left-[9.5px] top-1.5 w-3 h-3 rounded-full ring-4 ring-slate-900 ${
                i === events.length - 1 ? 'bg-emerald-500' : 'bg-cyan-500'
              }`}
              aria-hidden="true"
            />
            <div className="detectra-glass-card rounded-xl p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${eventTone(event.eventType)}`}>
                  {custodyEventLabel(event.eventType)}
                </span>
                <span className="text-xs text-slate-500">{formatDateTime(event.timestamp)}</span>
                <span className="text-[10px] text-slate-600 ml-auto font-mono">#{i + 1}</span>
              </div>
              <div className="mt-2 text-xs text-slate-700 dark:text-slate-300 space-y-0.5">
                {(event.fromCustodian || event.fromCustodianRole) && (
                  <p>
                    From: <span className="font-medium text-slate-800 dark:text-slate-200">{event.fromCustodian ? personName(event.fromCustodian) : '—'}</span>
                    {event.fromCustodianRole ? ` · ${event.fromCustodianRole}` : ''}
                  </p>
                )}
                {(event.toCustodian || event.toCustodianRole) && (
                  <p>
                    To: <span className="font-medium text-slate-800 dark:text-slate-200">{event.toCustodian ? personName(event.toCustodian) : '—'}</span>
                    {event.toCustodianRole ? ` · ${event.toCustodianRole}` : ''}
                  </p>
                )}
                {event.performedBy && (
                  <p>
                    By: <span className="font-medium text-slate-800 dark:text-slate-200">{personName(event.performedBy)}</span>
                    {event.performedByRole ? ` · ${event.performedByRole}` : ''}
                  </p>
                )}
                {event.reason && <p>Reason: {event.reason}</p>}
                {event.notes && <p>Notes: {event.notes}</p>}
                {event.location && <p>Location: {event.location}</p>}
                {event.integrityHash && (
                  <p className="break-all flex items-center gap-1.5 pt-1">
                    <FingerPrintIcon className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                    <span className="font-mono text-[11px] text-emerald-300/90">{event.integrityHash}</span>
                  </p>
                )}
              </div>
              <div className="mt-2 text-[10px] text-slate-500 break-all space-y-0.5 border-t border-slate-200 dark:border-slate-800 pt-2 font-mono">
                <p>
                  eventHash: <code className="text-slate-600 dark:text-slate-400">{event.eventHash}</code>
                </p>
                <p>
                  previous: <code className="text-slate-600">{event.previousEventHash || '—'}</code>
                </p>
              </div>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}