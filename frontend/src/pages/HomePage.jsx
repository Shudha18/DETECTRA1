import React from 'react';
import { Link } from 'react-router-dom';
import {
  ShieldCheckIcon, DocumentTextIcon, FingerPrintIcon,
  CpuChipIcon, ArrowPathIcon, ClipboardDocumentCheckIcon, BellAlertIcon,
  LockClosedIcon, KeyIcon, CheckBadgeIcon,
  ShieldExclamationIcon, EyeIcon, ChevronRightIcon,
  PaperAirplaneIcon, UserGroupIcon, CheckCircleIcon,
} from '@heroicons/react/24/outline';

const FEATURES = [
  { icon: ShieldCheckIcon, title: 'Secure Case Management', desc: 'Manage investigation cases, assignments, notes, timelines and case activity from one secure workspace.' },
  { icon: DocumentTextIcon, title: 'Digital Document Intelligence', desc: 'Securely upload, classify and analyze investigation documents with AI-assisted OCR and verification.' },
  { icon: FingerPrintIcon, title: 'Evidence & Chain of Custody', desc: 'Track digital evidence, custody transfers, integrity verification and examination history.' },
  { icon: CpuChipIcon, title: 'AI Investigation Intelligence', desc: 'Search authorized investigation data and receive AI-assisted summaries, relationships and insights.' },
  { icon: ArrowPathIcon, title: 'Controlled Approval Workflow', desc: 'Move documents and investigation records through role-based multi-level approval workflows.' },
  { icon: BellAlertIcon, title: 'Women Safety Response', desc: 'Support SOS and emergency-response workflows with privacy-aware access controls.' },
];

const SECURITY_ITEMS = [
  { icon: KeyIcon, label: 'RBAC', title: 'Role-Based Access Control' },
  { icon: ShieldExclamationIcon, label: 'MFA', title: 'Multi-Factor Authentication' },
  { icon: ClipboardDocumentCheckIcon, label: 'Audit', title: 'Tamper-Evident Audit Trails' },
  { icon: CheckBadgeIcon, label: 'Integrity', title: 'SHA-256 Integrity Verification' },
  { icon: EyeIcon, label: 'Privacy', title: 'Sensitivity & Access Controls' },
  { icon: CpuChipIcon, label: 'AI Advisory', title: 'Human-in-the-Loop AI' },
];

const WORKFLOW_STEPS = [
  'Case', 'Document', 'AI Analysis', 'Evidence', 'Chain of Custody', 'Workflow', 'Approval', 'Audit',
];

function AnimatedNodes() {
  return (
    <div className="absolute inset-0 overflow-hidden pointer-events-none" aria-hidden="true">
      {[...Array(6)].map((_, i) => (
        <div key={i} className="detectra-pulse-node absolute" style={{
          left: `${15 + i * 14}%`, top: `${20 + (i % 3) * 25}%`,
          animationDelay: `${i * 0.7}s`,
        }} />
      ))}
      {[...Array(4)].map((_, i) => (
        <div key={`f${i}`} className="detectra-flow-line absolute h-32" style={{
          left: `${20 + i * 20}%`, top: 0, animationDelay: `${i * 1.5}s`,
        }} />
      ))}
    </div>
  );
}

export default function HomePage() {
  return (
    <div className="min-h-screen text-white detectra-hero-gradient">
      {/* Nav */}
      <nav className="detectra-glass sticky top-0 z-50 border-b border-white/5">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <ShieldCheckIcon className="w-7 h-7 text-cyan-400" />
            <span className="text-lg font-bold tracking-tight">DETECTRA</span>
          </div>
          <div className="flex items-center gap-3">
            <Link
              to="/women-safety"
              className="hidden sm:inline-flex px-4 py-2 rounded-lg text-sm font-semibold text-slate-300 hover:text-white transition-colors"
            >
              Women Safety
            </Link>
            <Link to="/login" className="detectra-btn-primary px-5 py-2 rounded-lg text-sm font-semibold text-white">
              Secure Login
            </Link>
          </div>
        </div>
      </nav>

      {/* Hero */}
      <section className="relative overflow-hidden py-24 sm:py-32 lg:py-40">
        <AnimatedNodes />
        <div className="detectra-glow" />
        <div className="relative max-w-5xl mx-auto px-4 text-center">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-medium bg-cyan-500/10 text-cyan-300 border border-cyan-500/20 mb-8">
            <LockClosedIcon className="w-3.5 h-3.5" />
            Secure Investigation & Document Intelligence Platform
          </div>
          <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold leading-tight tracking-tight">
            Secure Intelligence for{' '}
            <span className="bg-gradient-to-r from-cyan-400 to-blue-400 bg-clip-text text-transparent">Modern Investigations</span>
          </h1>
          <p className="mt-6 text-lg sm:text-xl text-slate-300 max-w-3xl mx-auto leading-relaxed">
            Detectra brings investigations, digital documents, evidence, AI-assisted analysis,
            secure workflows and emergency response into one trusted platform.
          </p>
          <div className="mt-10 flex flex-col sm:flex-row items-center justify-center gap-4">
            <Link to="/login" className="detectra-btn-primary w-full sm:w-auto px-8 py-3.5 rounded-lg text-base font-semibold text-white inline-flex items-center justify-center gap-2">
              Secure Login <ChevronRightIcon className="w-4 h-4" />
            </Link>
            <a href="#features" className="w-full sm:w-auto px-8 py-3.5 rounded-lg text-base font-semibold text-slate-300 border border-white/10 hover:border-white/20 hover:text-white transition-colors inline-flex items-center justify-center">
              Explore Platform
            </a>
          </div>
        </div>
      </section>

      {/* Women Safety — the visible entry point from the main platform */}
      <section id="women-safety" className="py-20 sm:py-28 border-t border-white/5">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-10 lg:gap-16 items-center">
            <div>
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-medium bg-cyan-500/10 text-cyan-300 border border-cyan-500/20 mb-6">
                <ShieldCheckIcon className="w-3.5 h-3.5" />
                Personal Safety
              </div>
              <h2 className="text-3xl sm:text-4xl font-bold tracking-tight">
                Women Safety
              </h2>
              <p className="mt-4 text-slate-300 leading-relaxed">
                A private, simple space for your own safety. Set up a safety profile in a couple of
                minutes, start a Safe Journey when you travel, check in as you go, and reach your
                emergency contacts if something feels wrong.
              </p>
              <ul className="mt-6 space-y-2.5 text-sm text-slate-400">
                {[
                  'Your safety profile is visible only to you.',
                  'Location is shared only while a journey or emergency is active.',
                  'Emergency contacts are never called or messaged automatically.',
                ].map((point) => (
                  <li key={point} className="flex items-start gap-2.5">
                    <CheckCircleIcon className="w-4 h-4 mt-0.5 shrink-0 text-cyan-400" />
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-8 flex flex-col sm:flex-row gap-3">
                <Link
                  to="/women-safety/register"
                  className="detectra-btn-primary w-full sm:w-auto px-8 py-3.5 rounded-lg text-base font-semibold text-white inline-flex items-center justify-center gap-2"
                >
                  Register for Women Safety <ChevronRightIcon className="w-4 h-4" />
                </Link>
                <Link
                  to="/women-safety"
                  className="w-full sm:w-auto px-8 py-3.5 rounded-lg text-base font-semibold text-slate-200 border border-white/10 hover:border-white/20 hover:text-white transition-colors inline-flex items-center justify-center"
                >
                  How it works
                </Link>
              </div>
              <p className="mt-4 text-xs text-slate-500">
                Already registered?{' '}
                <Link to="/login" className="text-cyan-400 hover:text-cyan-300 transition-colors">
                  Sign in
                </Link>
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {[
                {
                  title: 'Start a Safe Journey',
                  desc: 'Tell us where you are going and check in as you travel.',
                  icon: PaperAirplaneIcon,
                },
                {
                  title: 'Emergency contacts',
                  desc: 'Keep trusted people ready without sharing everything.',
                  icon: UserGroupIcon,
                },
                {
                  title: 'One-tap SOS',
                  desc: 'Alert the safety response team immediately.',
                  icon: BellAlertIcon,
                },
                {
                  title: 'Private by design',
                  desc: 'Only you can see your safety profile and journeys.',
                  icon: LockClosedIcon,
                },
              ].map((item) => (
                <div key={item.title} className="detectra-glass-card rounded-xl p-5">
                  <div className="w-9 h-9 rounded-lg bg-cyan-500/10 flex items-center justify-center mb-3">
                    <item.icon className="w-5 h-5 text-cyan-400" />
                  </div>
                  <h3 className="text-sm font-semibold text-white">{item.title}</h3>
                  <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">{item.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Features */}
      <section id="features" className="py-20 sm:py-28 border-t border-white/5">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-16">
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight">Platform Capabilities</h2>
            <p className="mt-4 text-slate-400 max-w-2xl mx-auto">Comprehensive investigation infrastructure built for security, transparency and operational control.</p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {FEATURES.map((f, i) => (
              <div key={i} className="detectra-glass-card rounded-xl p-6 group">
                <div className="w-10 h-10 rounded-lg bg-cyan-500/10 flex items-center justify-center mb-4 group-hover:bg-cyan-500/20 transition-colors">
                  <f.icon className="w-5 h-5 text-cyan-400" />
                </div>
                <h3 className="text-base font-semibold text-white mb-2">{f.title}</h3>
                <p className="text-sm text-slate-400 leading-relaxed">{f.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Security */}
      <section className="py-20 sm:py-28 border-t border-white/5">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-16">
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight">Security Foundation</h2>
            <p className="mt-4 text-slate-400 max-w-2xl mx-auto">Built on enterprise security principles to protect investigation integrity.</p>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
            {SECURITY_ITEMS.map((s, i) => (
              <div key={i} className="detectra-glass-card rounded-xl p-5 text-center group">
                <div className="w-10 h-10 rounded-lg bg-blue-500/10 flex items-center justify-center mx-auto mb-3 group-hover:bg-blue-500/20 transition-colors">
                  <s.icon className="w-5 h-5 text-blue-400" />
                </div>
                <p className="text-xs font-bold text-blue-300 uppercase tracking-wider">{s.label}</p>
                <p className="text-xs text-slate-400 mt-1">{s.title}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Investigation Workflow */}
      <section className="py-20 sm:py-28 border-t border-white/5">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-16">
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight">Investigation Flow</h2>
            <p className="mt-4 text-slate-400">End-to-end case lifecycle from initiation to audit.</p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 sm:gap-0">
            {WORKFLOW_STEPS.map((step, i) => (
              <React.Fragment key={i}>
                <div className="detectra-glass-card rounded-lg px-4 py-3 text-center min-w-[110px]">
                  <p className="text-xs text-cyan-400 font-bold uppercase tracking-wider">{step}</p>
                </div>
                {i < WORKFLOW_STEPS.length - 1 && (
                  <ChevronRightIcon className="w-5 h-5 text-cyan-500/40 hidden sm:block mx-1" />
                )}
              </React.Fragment>
            ))}
          </div>
        </div>
      </section>

      {/* AI Advisory */}
      <section className="py-12 border-t border-white/5">
        <div className="max-w-3xl mx-auto px-4 text-center">
          <p className="text-sm text-slate-500 leading-relaxed">
            AI analysis provides decision-support indicators. Final verification and authorization remain with designated human officers.
          </p>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-white/5 py-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <ShieldCheckIcon className="w-5 h-5 text-cyan-400" />
            <span className="text-sm font-semibold">DETECTRA</span>
            <span className="text-xs text-slate-500 ml-1">Secure Investigation & Document Intelligence Platform</span>
          </div>
          <div className="flex items-center gap-6 text-xs text-slate-500">
            <span>Security</span>
            <span>Privacy</span>
            <span>System Status</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
