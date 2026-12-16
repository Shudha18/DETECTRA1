import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ShieldCheckIcon,
  HeartIcon,
  MapPinIcon,
  PhoneIcon,
  ClockIcon,
  CheckCircleIcon,
} from '@heroicons/react/24/outline';
import WomenSafetyPublicShell from './WomenSafetyPublicShell';
import useAuth from '../../hooks/useAuth';

const PROMISES = [
  { icon: MapPinIcon, title: 'Share your trip', body: 'Tell us where you are going and when you expect to arrive.' },
  { icon: PhoneIcon, title: 'Keep someone informed', body: 'Name one person to contact if you do not check in.' },
  { icon: ClockIcon, title: 'Check in when you arrive', body: 'One tap when you reach your destination safely.' },
  { icon: CheckCircleIcon, title: 'Get help fast', body: 'Raise an emergency alert whenever you need it.' },
];

/**
 * WOMEN SAFETY — the entry point in the main DETECTRA platform.
 *
 * This is the door a woman who has never used DETECTRA walks through. It lives
 * inside the existing frontend and leads to the existing authentication
 * architecture: there is no second application, no separate brand and no new
 * account system. The only two things she has to understand are "Get Started"
 * and "I already have an account".
 *
 * Investigation vocabulary is deliberately absent from this screen.
 */
export default function WomenSafetyEntryPage() {
  const navigate = useNavigate();
  const { isAuthenticated, isWomenUser, loading } = useAuth();

  // A signed-in woman should never be asked to register again.
  React.useEffect(() => {
    if (!loading && isAuthenticated && isWomenUser()) {
      navigate('/women-safety/home', { replace: true });
    }
  }, [loading, isAuthenticated, navigate, isWomenUser]);

  return (
    <WomenSafetyPublicShell maxWidth="max-w-3xl">
      {/* Hero */}
      <section className="detectra-glass-card rounded-3xl p-7 sm:p-10">
        <span className="inline-flex items-center gap-2 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-300">
          <ShieldCheckIcon className="h-3.5 w-3.5" aria-hidden="true" />
          Women Safety
        </span>

        <h1 className="mt-5 text-3xl font-bold leading-tight tracking-tight text-white sm:text-4xl">
          Women Safety
        </h1>
        <p className="mt-2 text-lg font-semibold text-cyan-200">
          Personal safety while you travel
        </p>

        <p className="mt-3 max-w-xl text-sm leading-relaxed text-slate-300 sm:text-base">
          Set up your safety profile once, then start a journey whenever you travel somewhere.
        </p>

        {/* The two doors. Both stay inside the safety product: neither one leads
            to the staff sign-in screen, which is where a woman used to be asked
            to pick an internal job title. */}
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <Link
            to="/women-safety/register"
            className="detectra-btn-primary inline-flex min-h-[56px] w-full items-center justify-center gap-2 rounded-xl px-7 text-base font-semibold text-white sm:w-auto"
          >
            Create Safety Account
          </Link>
          <Link
            to="/women-safety/login"
            className="inline-flex min-h-[56px] w-full items-center justify-center gap-2 rounded-xl border border-white/15 px-7 text-base font-semibold text-slate-200 transition-colors hover:border-white/30 hover:text-white sm:w-auto"
          >
            Women Safety Login
          </Link>
        </div>
      </section>

      {/* What it does — four plain-language promises, no platform jargon */}
      <section className="mt-6" aria-label="What Women Safety does">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {PROMISES.map((p) => (
            <div key={p.title} className="detectra-glass-card flex gap-3.5 rounded-2xl p-5">
              <span
                aria-hidden="true"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-cyan-500/10"
              >
                <p.icon className="h-5 w-5 text-cyan-400" />
              </span>
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-slate-100">{p.title}</h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">{p.body}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Reassurance without over-promising */}
      <p className="mt-6 flex items-start gap-2.5 text-xs leading-relaxed text-slate-500">
        <HeartIcon className="mt-0.5 h-4 w-4 shrink-0 text-slate-600" aria-hidden="true" />
        <span>
          You choose what is shared and who is contacted. Your location is shared only while a
          journey or emergency is active — DETECTRA does not track you at other times.
        </span>
      </p>
    </WomenSafetyPublicShell>
  );
}
