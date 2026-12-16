import React from 'react';
import Layout from '../../components/common/Layout';
import CaseList from '../../components/cases/CaseList';

export default function CaseListPage() {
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
              Case Management
              <span className="inline-flex items-center rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-cyan-300">
                INVESTIGATION OPERATIONS
              </span>
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              DETECTRA · Track, search and manage investigation cases
            </p>
          </div>
        </div>

        <CaseList />
      </div>
    </Layout>
  );
}