import React, { useEffect, useState } from 'react';
import Layout from '../../components/common/Layout';
import LoadingSpinner from '../../components/common/LoadingSpinner';
import EvidenceList from '../../components/evidence/EvidenceList';
import evidenceService from '../../services/evidence.service';
import {
  CubeIcon,
  ShieldCheckIcon,
  BeakerIcon,
  LockClosedIcon,
  CheckBadgeIcon,
  ShieldExclamationIcon,
} from '@heroicons/react/24/outline';

const statTones = {
  indigo: 'border-indigo-500/20 bg-indigo-500/10 text-indigo-400',
  emerald: 'border-emerald-500/20 bg-emerald-500/10 text-emerald-400',
  amber: 'border-amber-500/20 bg-amber-500/10 text-amber-400',
  orange: 'border-orange-500/20 bg-orange-500/10 text-orange-400',
  cyan: 'border-cyan-500/20 bg-cyan-500/10 text-cyan-400',
  red: 'border-red-500/20 bg-red-500/10 text-red-400',
};

function StatTile({ label, value, icon: Icon, tone }) {
  return (
    <div className="detectra-glass-card rounded-xl p-4 flex items-center gap-3">
      <span className={`w-10 h-10 rounded-lg border flex items-center justify-center shrink-0 ${statTones[tone]}`}>
        <Icon className="w-5 h-5" aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <p className="text-xs text-slate-600 dark:text-slate-400 truncate">{label}</p>
        <p className="text-xl font-bold text-slate-900 dark:text-slate-50">{value ?? '-'}</p>
      </div>
    </div>
  );
}

export default function EvidencePage() {
  const [summary, setSummary] = useState(null);
  const [loadingStats, setLoadingStats] = useState(true);

  useEffect(() => {
    evidenceService
      .getDashboard()
      .then((resp) => setSummary(resp.data.data?.summary || null))
      .catch(() => setSummary(null))
      .finally(() => setLoadingStats(false));
  }, []);

  const cards = [
    { label: 'Total Items', value: summary?.total, icon: CubeIcon, tone: 'indigo' },
    { label: 'In Custody', value: summary?.inCustody, icon: ShieldCheckIcon, tone: 'emerald' },
    { label: 'Under Examination', value: summary?.underExamination, icon: BeakerIcon, tone: 'amber' },
    { label: 'Sealed', value: summary?.sealed, icon: LockClosedIcon, tone: 'orange' },
    { label: 'Integrity Checked', value: summary?.integrityChecked, icon: CheckBadgeIcon, tone: 'cyan' },
    { label: 'Integrity Issues', value: summary?.integrityIssues, icon: ShieldExclamationIcon, tone: 'red' },
  ];

  return (
    <Layout>
      {/* Ambient background */}
      <div className="pointer-events-none fixed inset-0 z-0 opacity-70" aria-hidden="true">
        <div className="absolute inset-0 bg-gradient-to-b from-slate-100 via-slate-50 to-slate-100 dark:from-slate-950 dark:via-[#0a1122] dark:to-slate-950" />
        <div className="detectra-grid-bg absolute inset-0" />
      </div>

      <div className="relative z-10">
        {/* -------- Page header -------- */}
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-50 tracking-tight flex items-center gap-3">
              Evidence Management
              <span className="inline-flex items-center rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-cyan-300">
                SECURE EVIDENCE &amp; CHAIN OF CUSTODY
              </span>
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              DETECTRA · Registered, sealed and traceable case evidence with tamper-evident custody
            </p>
          </div>
        </div>

        {/* Stats strip */}
        {loadingStats ? (
          <div className="flex justify-center py-6 mb-2">
            <LoadingSpinner message="Loading dashboard..." />
          </div>
        ) : summary ? (
          <div className="mb-5 grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
            {cards.map((c) => (
              <StatTile key={c.label} {...c} />
            ))}
          </div>
        ) : (
          <p className="text-sm text-slate-500 mb-5">Dashboard stats unavailable.</p>
        )}

        <EvidenceList />
      </div>
    </Layout>
  );
}