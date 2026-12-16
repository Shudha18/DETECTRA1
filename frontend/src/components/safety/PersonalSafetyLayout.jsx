import React from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  HomeIcon,
  UserGroupIcon,
  MapPinIcon,
  ClockIcon,
  UserIcon,
  ArrowRightOnRectangleIcon,
} from '@heroicons/react/24/outline';
import useAuth from '../../hooks/useAuth';
import { SAFETY_ICONS } from './safetyIcons';

const ShieldGlyph = SAFETY_ICONS.shield;
const JourneyGlyph = SAFETY_ICONS.journeyStart;
const ContactGlyph = UserGroupIcon;
const SosGlyph = SAFETY_ICONS.sos;

/**
 * The entire navigation a WOMEN_USER is ever shown.
 *
 * This is the whole point of the component. The shared <Layout> carries the
 * internal sidebar and header, and that sidebar is how a survivor kept ending
 * up in front of Cases, Workflow, Evidence, Audit, AI search, user management
 * and a "Demo Workflow Guide" describing how the agency's own process works.
 * None of that is hers, and hiding individual items is not the fix, because the
 * route itself was still reachable by typing it.
 *
 * So her navigation is not a filtered version of the internal one. It is a
 * separate list of the seven things she can actually do, and the internal
 * modules are unreachable from this surface at all. There is no Cases, no
 * Workflow, no Evidence, no Audit, no AI, no Admin and no responder queue here,
 * and there is no disclosure that those exist.
 *
 * The responder's own queue is deliberately not a navigation item: how many
 * other women are currently in trouble is information she must never be able to
 * read, and a menu entry pointing at it would be a promise the server refuses.
 */
const NAV_ITEMS = [
  { to: '/women-safety/home', label: 'Home', icon: HomeIcon, mobilePrimary: true },
  { to: '/women-safety/journey', label: 'Journey', icon: JourneyGlyph, mobilePrimary: true },
  // "Movement" is her OWN live journey, never other women's and never a
  // location trail. The screen behind it is owner-scoped on the server.
  { to: '/women-safety/movement', label: 'My Movement', short: 'Movement', icon: MapPinIcon, mobilePrimary: true },
  { to: '/women-safety/contacts', label: 'Emergency Contacts', short: 'Contacts', icon: ContactGlyph },
  { to: '/women-safety/sos', label: 'SOS', icon: SosGlyph, danger: true, mobilePrimary: true },
  { to: '/women-safety/history', label: 'Safety History', short: 'History', icon: ClockIcon },
  { to: '/women-safety/profile', label: 'Profile', icon: UserIcon },
];

/**
 * Seven destinations do not fit a 320px bottom bar at a usable touch size, and
 * shrinking them until they do would push the SOS target below the 56px minimum
 * on the one screen where reach matters most.
 *
 * So the phone layout is two rows rather than one crowded row or a hidden menu:
 * the four things needed while travelling sit in the thumb-reachable bar, and
 * the three that are looked at deliberately sit in a strip directly above it.
 * Nothing is buried behind a hamburger, and all seven remain one tap away.
 */
const MOBILE_PRIMARY = NAV_ITEMS.filter((i) => i.mobilePrimary);
const MOBILE_SECONDARY = NAV_ITEMS.filter((i) => !i.mobilePrimary);

/**
 * Layout for the personal safety service only.
 *
 * Mobile-first, because this is used in the situation the product exists for:
 * possibly one-handed, possibly stressed, possibly in poor light. The four
 * actions are a fixed bottom bar with 56px+ targets reachable by a thumb, and
 * SOS is always present in it rather than being one level down.
 */
export default function PersonalSafetyLayout({ children }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const firstName = (user?.name || '').trim().split(/\s+/)[0] || 'there';

  const handleSignOut = async () => {
    await logout();
    // Deliberately the SAFETY sign-in page, not /login. /login now asks which
    // product you are signing in to, and the old behaviour (landing on the
    // staff role-selection screen) is exactly what made this feel like internal
    // software.
    navigate('/women-safety/login', { replace: true });
  };

  return (
    <div className="min-h-screen bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* A quiet top bar: who she is, and the one non-safety control she needs.
          No role badge. A WOMEN_USER is not shown her own role anywhere, because
          the role is an internal implementation detail and displaying it invites
          the reading that she is a kind of DETECTRA employee. */}
      <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800/80 bg-slate-950/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-3xl items-center justify-between px-4 sm:px-6">
          <Link
            to="/women-safety/home"
            className="flex min-h-[44px] items-center gap-2.5 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70"
          >
            <span aria-hidden="true" className="flex h-9 w-9 items-center justify-center rounded-lg bg-cyan-500/15">
              <ShieldGlyph className="h-5 w-5 text-cyan-300" />
            </span>
            <span className="text-base font-bold tracking-tight text-slate-900 dark:text-white">My Safety</span>
          </Link>

          <div className="flex items-center gap-1">
            <span className="hidden text-sm text-slate-600 dark:text-slate-400 sm:inline">Hi, {firstName}</span>
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-slate-600 dark:text-slate-400 transition-colors hover:text-slate-900 dark:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70"
            >
              <ArrowRightOnRectangleIcon className="h-5 w-5" aria-hidden="true" />
              <span className="sr-only sm:not-sr-only">Sign out</span>
            </button>
          </div>
        </div>
      </header>

      {/* Desktop / tablet navigation. The same four items as the bottom bar, so
          there is one navigation model rather than two. */}
      <nav aria-label="Personal safety" className="mx-auto hidden max-w-3xl px-4 pt-5 sm:block sm:px-6">
        <ul className="flex flex-wrap gap-2">
          {NAV_ITEMS.map((item) => (
            <li key={item.to}>
              <NavLink
                to={item.to}
                className={({ isActive }) =>
                  [
                    'inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70',
                    item.danger
                      ? 'bg-red-500/15 text-red-200 hover:bg-red-500/25'
                      : isActive
                        ? 'bg-cyan-500/15 text-cyan-200'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-100 dark:bg-slate-800/60 hover:text-slate-800 dark:hover:text-slate-200',
                  ].join(' ')
                }
              >
                <item.icon className="h-4 w-4" aria-hidden="true" />
                <span className="hidden md:inline">{item.label}</span>
                <span className="md:hidden">{item.short || item.label}</span>
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      {/* Content. Bottom padding clears the fixed mobile tab bar. */}
      <main className="mx-auto max-w-3xl px-4 pb-40 pt-5 sm:px-6 sm:pb-12">{children}</main>

      {/* Mobile secondary navigation. Scrollable because the labels are words,
          not abbreviations, and a chip that reads "Hstry" helps nobody. */}
      <nav
        aria-label="Personal safety, more"
        className="fixed inset-x-0 bottom-[calc(64px+env(safe-area-inset-bottom))] z-30 border-t border-slate-200 dark:border-slate-800/80 bg-slate-950/95 backdrop-blur sm:hidden"
      >
        <ul className="mx-auto flex max-w-3xl gap-1.5 overflow-x-auto px-2 py-2">
          {MOBILE_SECONDARY.map((item) => (
            <li key={item.to}>
              <NavLink
                to={item.to}
                className={({ isActive }) =>
                  [
                    'inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-cyan-400/70',
                    isActive ? 'bg-cyan-500/15 text-cyan-200' : 'text-slate-600 dark:text-slate-400',
                  ].join(' ')
                }
              >
                <item.icon className="h-4 w-4" aria-hidden="true" />
                {item.short || item.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      {/* Mobile tab bar. Fixed so SOS is the same distance away on every page. */}
      <nav
        aria-label="Personal safety"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 dark:border-slate-800 bg-slate-950/95 pb-[env(safe-area-inset-bottom)] backdrop-blur sm:hidden"
      >
        <ul className="mx-auto flex max-w-3xl">
          {MOBILE_PRIMARY.map((item) => (
            <li key={item.to} className="flex-1">
              <NavLink
                to={item.to}
                className={({ isActive }) =>
                  [
                    'flex min-h-[64px] flex-col items-center justify-center gap-1 px-1 py-2 text-[11px] font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-cyan-400/70',
                    item.danger
                      ? 'text-red-300'
                      : isActive
                        ? 'text-cyan-300'
                        : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300',
                  ].join(' ')
                }
              >
                <item.icon className="h-6 w-6" aria-hidden="true" />
                {item.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
