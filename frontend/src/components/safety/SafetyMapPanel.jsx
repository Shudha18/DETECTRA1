import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MapIcon, ExclamationTriangleIcon } from '@heroicons/react/24/outline';
import 'leaflet/dist/leaflet.css';
import { mapsService, OSM_TILE_URL, OSM_ATTRIBUTION } from '../../services/maps.service';

/**
 * A real OpenStreetMap map (Leaflet tiles), or an honest statement of why there
 * is not one.
 *
 * Unlike the previous Google-backed panel, this needs no API key, so the normal
 * path draws a genuine map with the attribution OpenStreetMap requires. When the
 * Leaflet bundle cannot be loaded it says so in those words.
 *
 * What it will never do: draw a stylised "map", print a fabricated distance or
 * route, or leave a silent grey rectangle where the map should be.
 *
 * Markers are drawn as SVG circle markers (no image assets), so the map renders
 * identically in the browser and under jsdom in tests.
 */
export default function SafetyMapPanel({
  title = 'Map',
  origin = null,
  destination = null,
  currentLocation = null,
  className = '',
}) {
  const configured = mapsService.isConfigured();

  const containerRef = useRef(null);
  const mapRef = useRef(null);

  // null = not attempted yet; 'loading' = Leaflet in flight; 'failed' = reason known.
  const [loadError, setLoadError] = useState(null);
  const [ready, setReady] = useState(false);

  // Coordinates as flat primitives first. Callers pass fresh object literals on
  // every render, so depending on the objects themselves would tear the map
  // down and rebuild it constantly. Comparing the numbers is what actually
  // decides whether a position moved.
  const originLat = origin ? Number(origin.lat) : NaN;
  const originLng = origin ? Number(origin.lng) : NaN;
  const destLat = destination ? Number(destination.lat) : NaN;
  const destLng = destination ? Number(destination.lng) : NaN;
  const hereLat = currentLocation ? Number(currentLocation.lat) : NaN;
  const hereLng = currentLocation ? Number(currentLocation.lng) : NaN;

  const originPoint = useMemo(
    () => (Number.isFinite(originLat) && Number.isFinite(originLng) ? { lat: originLat, lng: originLng } : null),
    [originLat, originLng]
  );
  const destPoint = useMemo(
    () => (Number.isFinite(destLat) && Number.isFinite(destLng) ? { lat: destLat, lng: destLng } : null),
    [destLat, destLng]
  );
  const herePoint = useMemo(
    () => (Number.isFinite(hereLat) && Number.isFinite(hereLng) ? { lat: hereLat, lng: hereLng } : null),
    [hereLat, hereLng]
  );

  const pointCount = [originPoint, destPoint, herePoint].filter(Boolean).length;
  const hasAnythingToShow = pointCount > 0;

  useEffect(() => {
    if (!configured) return undefined;

    let cancelled = false;
    setLoadError(null);
    setReady(false);

    mapsService
      .load()
      .then((L) => {
        if (cancelled || !containerRef.current || !L) return;

        const map = L.map(containerRef.current, {
          center: [originPoint?.lat ?? herePoint?.lat ?? destPoint?.lat ?? 0, originPoint?.lng ?? herePoint?.lng ?? destPoint?.lng ?? 0],
          zoom: pointCount > 1 ? 13 : 15,
          zoomControl: true,
          attributionControl: true,
          // Deliberate scrolling: a lone wheel event should scroll the page,
          // not zoom the map out from under the traveller.
          scrollWheelZoom: false,
        });
        mapRef.current = map;

        // The tile layer is OpenStreetMap's real tiles, with the attribution
        // its usage policy requires.
        L.tileLayer(OSM_TILE_URL, {
          attribution: OSM_ATTRIBUTION,
          maxZoom: 19,
        }).addTo(map);

        const points = [];
        const markerFor = (point, label, color) => {
          if (!point) return;
          L.circleMarker([point.lat, point.lng], {
            radius: 9,
            color: '#0f172a',
            weight: 2,
            fillColor: color,
            fillOpacity: 1,
          })
            .addTo(map)
            .bindTooltip(label, { direction: 'top' });
          points.push([point.lat, point.lng]);
        };

        markerFor(originPoint, 'Start', '#34d399');
        markerFor(destPoint, 'Destination', '#f472b6');
        markerFor(herePoint, 'You are here', '#93c5fd');

        // Fit to the real positions; never invent a view of a presumed route.
        if (points.length === 1) {
          map.setView(points[0], 15);
        } else if (points.length > 1) {
          map.fitBounds(L.latLngBounds(points).pad(0.2), { maxZoom: 15 });
        }

        setReady(true);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(err && (err.reason || err.message) ? err.reason || err.message : 'unknown');
      });

    return () => {
      cancelled = true;
      if (mapRef.current) {
        try {
          mapRef.current.remove();
        } catch {
          // Some environments (notably jsdom in tests) cannot fully tear down a
          // vector renderer. The map element is going away with the component
          // regardless, so a teardown error must not surface as a crash.
        }
        mapRef.current = null;
      }
    };
  }, [configured, originPoint, destPoint, herePoint, pointCount]);

  return (
    <section
      aria-label={title}
      className={`overflow-hidden rounded-2xl border border-white/10 bg-white/70 dark:bg-slate-900/50 ${className}`}
    >
      <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
          <MapIcon className="h-4 w-4 text-slate-600 dark:text-slate-400" aria-hidden="true" />
          {title}
        </h3>
        {loadError ? (
          <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-amber-200">
            Could not load
          </span>
        ) : null}
      </div>

      <div className="px-4 py-5">
        {!configured ? (
          <div className="rounded-xl border border-amber-500/25 bg-amber-500/[0.06] px-4 py-5">
            <p className="flex items-start gap-2.5 text-sm font-semibold text-amber-100">
              <ExclamationTriangleIcon
                className="mt-0.5 h-4 w-4 shrink-0 text-amber-300"
                aria-hidden="true"
              />
              {mapsService.unavailableNotice().title}
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-amber-100/70">
              {mapsService.unavailableNotice().detail}
            </p>
          </div>
        ) : loadError ? (
          <div className="rounded-xl border border-amber-500/25 bg-amber-500/[0.06] px-4 py-5">
            <p className="flex items-start gap-2.5 text-sm font-semibold text-amber-100">
              <ExclamationTriangleIcon
                className="mt-0.5 h-4 w-4 shrink-0 text-amber-300"
                aria-hidden="true"
              />
              {mapsService.loadFailedNotice().title}
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-amber-100/70">
              {mapsService.loadFailedNotice().detail}
            </p>
            {hasAnythingToShow && (
              <p className="mt-2.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                Your location and journey are still being recorded exactly as before — only the
                visual map is unavailable.
              </p>
            )}
          </div>
        ) : (
          <div>
            <div
              ref={containerRef}
              role="img"
              aria-label={hasAnythingToShow ? `${title} showing your journey on a real map` : `${title}`}
              className={`h-64 w-full rounded-xl border border-white/10 ${ready ? '' : 'animate-pulse bg-slate-100 dark:bg-slate-800/40'}`}
            />
            {!ready && (
              <p role="status" className="mt-2 text-xs text-slate-600 dark:text-slate-400">
                Loading the map…
              </p>
            )}
            {/* Attribution is also drawn on the map; repeated here so it is
                present even before tiles finish loading. */}
            <p className="mt-1.5 text-[11px] text-slate-500">
              Map data &copy;{' '}
              <a
                href="https://www.openstreetmap.org/copyright"
                target="_blank"
                rel="noopener noreferrer"
                className="underline hover:text-slate-700 dark:hover:text-slate-300"
              >
                OpenStreetMap
              </a>{' '}
              contributors
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
