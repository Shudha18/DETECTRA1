import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import Layout from '../../components/common/Layout';
import LoadingSpinner from '../../components/common/LoadingSpinner';
import StatusBadge from '../../components/common/StatusBadge';
import useAuth from '../../hooks/useAuth';
import sharingService from '../../services/sharing.service';
import { describeApiError } from '../../utils/requestErrors';
import {
  ShareIcon,
  ShieldExclamationIcon,
  LockClosedIcon,
  FolderOpenIcon,
  DocumentTextIcon,
  ClockIcon,
  ArrowPathIcon,
  ArrowRightIcon,
  XMarkIcon,
  CheckCircleIcon,
} from '@heroicons/react/24/outline';

const SENSITIVITY_PILL = {
  NORMAL: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
  CONFIDENTIAL: 'border-sky-500/30 bg-sky-500/10 text-sky-300',
  SENSITIVE: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  HIGHLY_CLASSIFIED: 'border-red-500/30 bg-red-500/10 text-red-300',
};

const RESOURCE_ICONS = {
  CASE: FolderOpenIcon,
  DOCUMENT: DocumentTextIcon,
};

function statusLabel(httpStatus) {
  switch (httpStatus) {
    case 401:
      return 'Authentication required. Please sign in again.';
    case 403:
      return 'You do not have permission to perform this action.';
    case 404:
      return 'Resource not found or unavailable.';
    case 409:
      return 'Resource state has changed. Refresh and try again.';
    case 422:
      return 'The request could not be processed as submitted.';
    case 429:
      return 'Too many requests. Please try again later.';
    case 500:
      return 'The server could not complete the request.';
    case 501:
      return 'Secure sharing is not enabled in this deployment.';
    default:
      return null;
  }
}

function StatTile({ label, value, icon: Icon, tone }) {
  const tones = {
    indigo: 'border-indigo-500/20 bg-indigo-500/10 text-indigo-400',
    amber: 'border-amber-500/20 bg-amber-500/10 text-amber-400',
    cyan: 'border-cyan-500/20 bg-cyan-500/10 text-cyan-400',
    slate: 'border-slate-300 dark:border-slate-600/30 bg-slate-100 dark:bg-slate-800/40 text-slate-600 dark:text-slate-400',
  };
  return (
    <div className="detectra-glass-card rounded-xl p-4 flex items-center gap-3">
      <span className={`w-10 h-10 rounded-lg border flex items-center justify-center shrink-0 ${tones[tone]}`}>
        <Icon className="w-5 h-5" aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <p className="text-xs text-slate-600 dark:text-slate-400 truncate">{label}</p>
        <p className="text-xl font-bold text-slate-900 dark:text-slate-50">{(value ?? '-').toLocaleString()}</p>
      </div>
    </div>
  );
}

export default function SharingPage() {
  const navigate = useNavigate();
  const { hasPermission } = useAuth();
  const canShare = hasPermission?.('documents.share');
  const canAudit = hasPermission?.('audit.view');

  const [capability, setCapability] = useState(null);
  const [probeLoading, setProbeLoading] = useState(true);
  const [resources, setResources] = useState([]);
  const [resourceLoading, setResourceLoading] = useState(true);
  const [resourceError, setResourceError] = useState('');
  const [activity, setActivity] = useState([]);
  const [activityLoading, setActivityLoading] = useState(canAudit);
  const [activityError, setActivityError] = useState('');
  const [shareError, setShareError] = useState(null);
  const [sharing, setSharing] = useState(false);

  const probeCapability = useCallback(async () => {
    setProbeLoading(true);
    try {
      await sharingService.getResourceShares({ limit: 1 });
      setCapability({ enabled: true, message: null, requestId: null });
    } catch (err) {
      const status = err?.response?.status;
      setCapability({
        enabled: status === 501 ? false : null,
        status,
        message: err?.response?.data?.message || describeApiError(err),
        requestId: err?.response?.data?.requestId || null,
      });
    } finally {
      setProbeLoading(false);
    }
  }, []);

  const loadResources = useCallback(async () => {
    setResourceLoading(true);
    setResourceError('');
    try {
      const [caseRes, docRes] = await Promise.all([
        sharingService.listCases({ page: 1, limit: 50 }),
        sharingService.listDocuments({ page: 1, limit: 50 }),
      ]);
      const caseList = (caseRes?.data?.data?.cases || []).map((c) => ({
        type: 'CASE',
        id: c._id,
        url: `/cases/${c._id}`,
        number: c.caseNumber || '—',
        title: c.title || 'Untitled case',
        sensitivity: c.sensitivity || 'NORMAL',
        status: c.status || 'unknown',
        caseNumber: c.caseNumber || '—',
        access: c.access || null,
      }));
      const docList = (docRes?.data?.data?.documents || []).map((d) => ({
        type: 'DOCUMENT',
        id: d._id,
        url: `/documents`,
        number: d.documentNumber || d.documentId || '—',
        title: d.title || 'Untitled document',
        sensitivity: d.sensitivity || 'NORMAL',
        status: d.status || 'unknown',
        caseNumber: d.case?.caseNumber || d.caseId?.caseNumber || d.caseNumber || '—',
        access: d.access || null,
      }));
      setResources([...caseList, ...docList]);
    } catch (err) {
      setResourceError(describeApiError(err, 'Unable to load authorized resources'));
    } finally {
      setResourceLoading(false);
    }
  }, []);

  const loadActivity = useCallback(async () => {
    if (!canAudit) return;
    setActivityLoading(true);
    setActivityError('');
    try {
      const res = await sharingService.listAudit({ page: 1, limit: 100 });
      const logs = res?.data?.data?.logs || [];
      const sharingLogs = logs.filter((l) => {
        const action = l.eventType || l.action || '';
        return /share|grant|revoke|permission/i.test(action) && !/LOCATION|JOURNEY/i.test(action);
      });
      setActivity(sharingLogs);
    } catch (err) {
      setActivityError(describeApiError(err, 'Unable to load collaboration activity'));
    } finally {
      setActivityLoading(false);
    }
  }, [canAudit]);

  useEffect(() => {
    probeCapability();
    loadResources();
    if (canAudit) loadActivity();
  }, [probeCapability, loadResources, loadActivity, canAudit]);

  const attemptShare = async (resource) => {
    setSharing(true);
    setShareError(null);
    try {
      await sharingService.shareResource({
        resourceType: resource.type,
        resourceId: resource.id,
        resourceNumber: resource.number,
        sensitivity: resource.sensitivity,
      });
      setShareError(null);
    } catch (err) {
      const status = err?.response?.status;
      const message = status === 501
        ? 'Secure sharing is not enabled in this deployment.'
        : (statusLabel(status) || describeApiError(err, 'Unable to process share request'));
      setShareError({
        status,
        title: status === 501 ? 'Sharing is not enabled' : 'Request failed',
        message,
        detail: err?.response?.data?.message || null,
        requestId: err?.response?.data?.requestId || null,
        resource,
      });
    } finally {
      setSharing(false);
    }
  };

  return (
    <Layout>
      <div className="pointer-events-none fixed inset-0 z-0 opacity-70" aria-hidden="true">
        <div className="absolute inset-0 bg-gradient-to-b from-slate-100 via-slate-50 to-slate-100 dark:from-slate-950 dark:via-[#0a1122] dark:to-slate-950" />
        <div className="detectra-grid-bg absolute inset-0" />
      </div>

      <div className="relative z-10">
        {/* -------- Hero -------- */}
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-50 tracking-tight flex items-center gap-3">
            SECURE COLLABORATION
            <span className="inline-flex items-center rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-cyan-300">
              <LockClosedIcon className="w-3 h-3 mr-1" aria-hidden="true" /> AUDITED ACCESS
            </span>
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Control authorized access to investigation records and track collaboration activity securely.
          </p>
        </div>

        {/* -------- Capability / permission banner -------- */}
        <div className="mb-5 detectra-glass-card rounded-2xl p-5">
          {probeLoading ? (
            <div className="flex items-center gap-3">
              <LoadingSpinner small message="Checking sharing capability..." />
            </div>
          ) : capability && capability.enabled === false ? (
            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
              <span className="w-10 h-10 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-400 flex items-center justify-center shrink-0">
                <ShieldExclamationIcon className="w-5 h-5" aria-hidden="true" />
              </span>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-amber-200">Secure sharing is currently unavailable</p>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  External document sharing has not been enabled in this deployment.
                  {capability.message ? ` Backend response: "${capability.message}".` : ''}
                  {capability.requestId ? ` (${capability.requestId})` : ''}
                </p>
              </div>
              <div className="flex gap-2 shrink-0">
                {canShare && (
                  <button
                    onClick={() => resources.length && attemptShare(resources[0])}
                    disabled={sharing}
                    className="inline-flex items-center px-4 py-2 text-xs font-medium bg-amber-600/80 hover:bg-amber-600 disabled:opacity-50 text-white rounded-xl transition-colors"
                  >
                    <ShareIcon className="w-4 h-4 mr-1.5" aria-hidden="true" /> Test sharing capability
                  </button>
                )}
                <button
                  onClick={probeCapability}
                  className="inline-flex items-center px-4 py-2 text-xs text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800/60 hover:bg-slate-200 dark:hover:bg-slate-700/60 border border-slate-300 dark:border-slate-700/40 rounded-xl transition-colors"
                >
                  <ArrowPathIcon className="w-4 h-4 mr-1.5" aria-hidden="true" /> Recheck
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-3">
              <span className="w-10 h-10 rounded-lg border border-slate-300 dark:border-slate-600/40 bg-slate-100 dark:bg-slate-800/40 text-slate-600 dark:text-slate-400 flex items-center justify-center shrink-0">
                <ClockIcon className="w-5 h-5" aria-hidden="true" />
              </span>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">Sharing capability status unknown</p>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">Could not confirm the secure sharing state at this time.</p>
              </div>
              <button
                onClick={probeCapability}
                className="inline-flex items-center px-4 py-2 text-xs text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800/60 hover:bg-slate-200 dark:hover:bg-slate-700/60 border border-slate-300 dark:border-slate-700/40 rounded-xl transition-colors shrink-0"
              >
                <ArrowPathIcon className="w-4 h-4 mr-1.5" aria-hidden="true" /> Recheck
              </button>
            </div>
          )}
          <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-800/60 flex flex-wrap gap-2 text-[11px]">
            {canShare ? (
              <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-emerald-900/30 text-emerald-300 border border-emerald-800/40">
                <CheckCircleIcon className="w-3.5 h-3.5 mr-1" aria-hidden="true" /> Sharing controls are available for your account
              </span>
            ) : (
              <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800/50 text-slate-600 dark:text-slate-400 border border-slate-300 dark:border-slate-700/40">
                <LockClosedIcon className="w-3.5 h-3.5 mr-1" aria-hidden="true" /> Sharing controls are restricted for your account
              </span>
            )}
            <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800/40 text-slate-500 border border-slate-300 dark:border-slate-700/40">
              Authorization is enforced by the backend
            </span>
          </div>
        </div>

        {/* -------- Stats (real values only) -------- */}
        <div className="mb-5 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <StatTile label="Sharing Capability" value={capability?.enabled === false ? 'Disabled' : 'Unknown'} icon={ShareIcon} tone="amber" />
          <StatTile label="Authorized Cases" value={resources.filter((r) => r.type === 'CASE').length} icon={FolderOpenIcon} tone="indigo" />
          <StatTile label="Authorized Documents" value={resources.filter((r) => r.type === 'DOCUMENT').length} icon={DocumentTextIcon} tone="cyan" />
        </div>

        {/* -------- Authorized resources -------- */}
        <div className="mb-5 detectra-glass-card rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800/60 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Authorized Resources</h2>
              <p className="text-[11px] text-slate-500 mt-0.5">Records you are permitted to view in this deployment</p>
            </div>
            {resourceLoading && <LoadingSpinner small message="Loading..." />}
          </div>

          {resourceLoading ? (
            <div className="flex justify-center py-14"><LoadingSpinner size="lg" /></div>
          ) : resourceError ? (
            <div className="bg-red-950/40 border-t border-red-800/40 p-8 text-center">
              <p className="text-red-300 text-sm">{resourceError}</p>
              <button onClick={loadResources} className="mt-4 px-4 py-2 text-xs text-red-200 bg-red-900/30 hover:bg-red-800/40 rounded-lg transition-colors">Retry</button>
            </div>
          ) : resources.length === 0 ? (
            <div className="py-16 px-6 text-center">
              <LockClosedIcon className="w-10 h-10 text-slate-700 mx-auto mb-3" aria-hidden="true" />
              <p className="text-sm text-slate-600 dark:text-slate-400">No authorized resources available to your account.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200 dark:border-slate-800/60">
                    <th className="px-5 py-3 font-medium">Type</th>
                    <th className="px-5 py-3 font-medium">Resource</th>
                    <th className="px-5 py-3 font-medium">Case</th>
                    <th className="px-5 py-3 font-medium">Sensitivity</th>
                    <th className="px-5 py-3 font-medium">Status</th>
                    <th className="px-5 py-3 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/50 text-sm">
                  {resources.map((r) => {
                    const Icon = RESOURCE_ICONS[r.type] || DocumentTextIcon;
                    const sensClass = SENSITIVITY_PILL[r.sensitivity] || SENSITIVITY_PILL.NORMAL;
                    return (
                      <tr key={`${r.type}-${r.id}`} className="hover:bg-slate-50 dark:bg-slate-900/30 transition-colors">
                        <td className="px-5 py-3">
                          <span className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400">
                            <Icon className="w-4 h-4 text-slate-500" aria-hidden="true" />
                            {r.type}
                          </span>
                        </td>
                        <td className="px-5 py-3">
                          <p className="text-slate-800 dark:text-slate-200 font-medium">{r.title}</p>
                          <p className="text-[11px] text-slate-500">{r.number}</p>
                        </td>
                        <td className="px-5 py-3 text-xs text-slate-600 dark:text-slate-400">{r.caseNumber}</td>
                        <td className="px-5 py-3">
                          <span className={`inline-flex px-2 py-0.5 rounded-full border text-[11px] font-medium ${sensClass}`}>
                            {r.sensitivity}
                          </span>
                        </td>
                        <td className="px-5 py-3"><StatusBadge status={r.status} /></td>
                        <td className="px-5 py-3 text-right">
                          {canShare ? (
                            <button
                              onClick={() => attemptShare(r)}
                              disabled={sharing}
                              className="inline-flex items-center px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-800/60 hover:bg-slate-200 dark:hover:bg-slate-700/60 border border-slate-300 dark:border-slate-700/40 disabled:opacity-50 rounded-lg transition-colors"
                            >
                              <ShareIcon className="w-3.5 h-3.5 mr-1" aria-hidden="true" /> Share
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-600">Read-only</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* -------- Collaboration activity -------- */}
        <div className="mb-5 detectra-glass-card rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800/60 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Collaboration Activity</h2>
              <p className="text-[11px] text-slate-500 mt-0.5">Relevant sharing events from the audit trail</p>
            </div>
            {activityLoading && <LoadingSpinner small message="Loading..." />}
          </div>

          {!canAudit ? (
            <div className="py-12 px-6 text-center">
              <ShieldExclamationIcon className="w-10 h-10 text-slate-700 mx-auto mb-3" aria-hidden="true" />
              <p className="text-sm text-slate-600 dark:text-slate-400">Audit visibility is restricted for your account.</p>
              <p className="text-xs text-slate-600 mt-1">The collaboration activity trail requires the audit.view permission.</p>
            </div>
          ) : activityLoading ? (
            <div className="flex justify-center py-14"><LoadingSpinner size="lg" /></div>
          ) : activityError ? (
            <div className="bg-red-950/40 border-t border-red-800/40 p-8 text-center">
              <p className="text-red-300 text-sm">{activityError}</p>
              <button onClick={loadActivity} className="mt-4 px-4 py-2 text-xs text-red-200 bg-red-900/30 hover:bg-red-800/40 rounded-lg transition-colors">Retry</button>
            </div>
          ) : activity.length === 0 ? (
            <div className="py-12 px-6 text-center">
              <LockClosedIcon className="w-10 h-10 text-slate-700 mx-auto mb-3" aria-hidden="true" />
              <p className="text-sm text-slate-600 dark:text-slate-400">No collaboration activity recorded.</p>
              <p className="text-xs text-slate-600 mt-1">Sharing is not enabled in this deployment, so no sharing events are expected.</p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-800/50 text-sm">
              {activity.map((l, i) => (
                <li key={l._id || i} className="px-5 py-3 flex items-center gap-3">
                  <ClockIcon className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="text-slate-800 dark:text-slate-200 text-xs">{(l.eventType || l.action || '').replace(/_/g, ' ')}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {new Date(l.timestamp).toLocaleString()} · {l.actorRole || 'system'}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* -------- 501 / error modal -------- */}
        {shareError && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4">
            <div className="detectra-card p-6 max-w-md w-full">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2 text-amber-400">
                  <ShieldExclamationIcon className="w-6 h-6" aria-hidden="true" />
                  <p className="text-sm font-semibold text-amber-300">{shareError.title}</p>
                </div>
                <button onClick={() => setShareError(null)} className="text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 transition-colors">
                  <XMarkIcon className="w-5 h-5" aria-hidden="true" />
                </button>
              </div>
              <p className="text-sm text-slate-800 dark:text-slate-200 mt-4">{shareError.message}</p>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-2">
                Your request was not completed because this deployment does not currently support secure sharing.
              </p>
              {shareError.detail && (
                <p className="text-[11px] text-slate-500 mt-3 bg-white/80 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800/70 rounded-lg px-3 py-2">
                  {shareError.detail}
                  {shareError.requestId ? ` (${shareError.requestId})` : ''}
                </p>
              )}
              {shareError.status === 403 && (
                <p className="text-xs text-red-300 mt-3">You do not have permission to perform this action.</p>
              )}
              <div className="flex gap-2 justify-end mt-5">
                <button
                  onClick={() => setShareError(null)}
                  className="px-4 py-2 text-xs text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800/60 hover:bg-slate-200 dark:hover:bg-slate-700/60 border border-slate-300 dark:border-slate-700/40 rounded-xl transition-colors"
                >
                  Close
                </button>
                <button
                  onClick={() => {
                    const res = shareError.resource;
                    setShareError(null);
                    if (res && res.url) navigate(res.url);
                  }}
                  className="inline-flex items-center px-4 py-2 text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl transition-colors"
                >
                  Return to resource <ArrowRightIcon className="w-3.5 h-3.5 ml-1.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </Layout>
  );
}