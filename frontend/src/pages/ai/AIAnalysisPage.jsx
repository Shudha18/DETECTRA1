import React from 'react';
import Layout from '../../components/common/Layout';
import AIDashboard from '../../components/ai/AIDashboard';

export default function AIAnalysisPage() {
  return (
    <Layout>
      <div className="relative">
        <div className="absolute inset-0 bg-gradient-to-b from-slate-100 via-slate-50 to-slate-100 dark:from-slate-950 dark:via-[#0a1122] dark:to-slate-950" />
        <div className="detectra-grid-bg absolute inset-0" />
        <div className="pointer-events-none absolute -top-32 right-0 h-72 w-[36rem] rounded-full bg-indigo-600/10 blur-3xl" />

        <div className="relative z-10 mx-auto max-w-5xl px-2">
          <div className="relative overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800/80 bg-white/70 dark:bg-slate-900/50 px-6 py-5 mb-6 backdrop-blur-sm">
            <div className="pointer-events-none absolute inset-0 detectra-grid-bg opacity-40" />
            <div className="relative flex items-start gap-3">
              <div>
                <h1 className="text-2xl font-bold bg-gradient-to-br from-white via-slate-100 to-slate-400 bg-clip-text text-transparent">
                  AI Analysis
                </h1>
                <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                  AI-assisted investigation intelligence workspace — case assistant, document analysis and service
                  status. Everything shown is advisory and derived from records you are authorized to view.
                </p>
              </div>
            </div>
          </div>

          <AIDashboard />
        </div>
      </div>
    </Layout>
  );
}