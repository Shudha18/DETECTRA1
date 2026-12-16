import React from 'react';
import Layout from '../../components/common/Layout';
import WorkflowBoard from '../../components/workflow/WorkflowBoard';

export default function WorkflowPage() {
  return (
    <Layout>
      <div className="relative overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800/80 bg-white/70 dark:bg-slate-900/50 px-6 py-5 mb-6 backdrop-blur-sm">
        <div className="pointer-events-none absolute inset-0 detectra-grid-bg opacity-40" />
        <div className="pointer-events-none absolute -top-24 -right-16 h-48 w-96 rounded-full bg-indigo-500/20 blur-3xl" />
        <div className="relative flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold bg-gradient-to-br from-white via-slate-100 to-slate-400 bg-clip-text text-transparent">
              Workflow &amp; Approvals
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              Manage investigation review, multi-level approvals and controlled workflow actions.
            </p>
          </div>
        </div>
      </div>
      <WorkflowBoard />
    </Layout>
  );
}