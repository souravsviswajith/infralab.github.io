import React, { useCallback, useEffect, useState } from 'react';
import {
  AdvancedMarker,
  APILoadingStatus,
  APIProvider,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useApiLoadingStatus,
} from '@vis.gl/react-google-maps';
import type { ResourceHealth, SimulatedRegion } from '@infralab/domain-models';

interface RegionsMapViewProps {
  regions: SimulatedRegion[];
  onQuotaExceeded: () => void;
}

const PIN_COLORS: Record<ResourceHealth, { background: string; borderColor: string }> = {
  healthy: { background: '#10b981', borderColor: '#047857' },
  degraded: { background: '#f59e0b', borderColor: '#b45309' },
  critical: { background: '#ef4444', borderColor: '#b91c1c' },
  offline: { background: '#64748b', borderColor: '#334155' },
};

const RegionMarker: React.FC<{
  region: SimulatedRegion;
  isSelected: boolean;
  onSelect: (regionId: string | null) => void;
}> = ({ region, isSelected, onSelect }) => {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const colors = PIN_COLORS[region.health];

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: region.lat, lng: region.lng }}
        title={`${region.name} (Simulated)`}
        onClick={() => onSelect(region.id)}
      >
        <Pin
          background={colors.background}
          borderColor={colors.borderColor}
          glyphColor="#ffffff"
        />
      </AdvancedMarker>

      {isSelected && marker && (
        <InfoWindow anchor={marker} onCloseClick={() => onSelect(null)} maxWidth={260}>
          <div className="text-slate-900 space-y-1 text-xs p-0.5">
            <div className="font-semibold text-sm">{region.name}</div>
            <div className="text-slate-600">
              Provider: {region.provider.toUpperCase()} · Code: {region.code}
            </div>
            <div className="font-mono tabular-nums text-slate-700">
              Health: {region.health.toUpperCase()} · Latency: {region.latencyMs}ms · Loss:{' '}
              {region.packetLossPct}%
            </div>
            <div className="text-[11px] text-slate-500 pt-1 border-t border-slate-200">
              Simulated cloud footprint — no real cloud resources provisioned.
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
};

const MapStatusObserver: React.FC<{
  onQuotaExceeded: () => void;
  onStatusError: (message: string | null) => void;
}> = ({ onQuotaExceeded, onStatusError }) => {
  const status = useApiLoadingStatus();

  useEffect(() => {
    if (status === APILoadingStatus.AUTH_FAILURE || status === APILoadingStatus.FAILED) {
      onQuotaExceeded();
      onStatusError(
        'Google Maps could not initialize (API key authorization or demo quota limit).'
      );
    } else if (status === APILoadingStatus.LOADED) {
      onStatusError(null);
    }
  }, [status, onQuotaExceeded, onStatusError]);

  return null;
};

export const RegionsMapView: React.FC<RegionsMapViewProps> = ({ regions, onQuotaExceeded }) => {
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;
  const [selectedRegionId, setSelectedRegionId] = useState<string | null>(
    regions[0]?.id ?? null
  );
  const [mapError, setMapError] = useState<string | null>(null);

  const handleSelect = useCallback((id: string | null) => {
    setSelectedRegionId(id);
  }, []);

  if (!apiKey) {
    return (
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-6 space-y-3">
        <h3 className="text-base font-semibold text-slate-100">
          Simulated Cloud Region Map
        </h3>
        <p className="text-sm text-slate-300">
          Google Maps API key is not present in the runtime environment. Showing tabular simulated
          region coordinates below.
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {regions.map((reg) => (
            <div
              key={reg.id}
              className="p-3 rounded-lg border border-slate-800 bg-slate-950/70 text-xs space-y-1"
            >
              <div className="font-semibold text-slate-100">{reg.name}</div>
              <div className="text-slate-400 font-mono tabular-nums">
                {reg.lat.toFixed(2)}, {reg.lng.toFixed(2)} · {reg.health.toUpperCase()} ·{' '}
                {reg.latencyMs}ms
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
        <span>
          Multi-provider simulated cloud regions (AWS, GCP, Azure, IBM) · Click pins to inspect
          simulated latency & health
        </span>
        <span className="font-mono">Simulated Footprint Only</span>
      </div>

      {mapError && (
        <div className="p-3 rounded-lg border border-amber-500/40 bg-amber-950/30 text-amber-200 text-xs">
          {mapError}
        </div>
      )}

      <div className="w-full h-[460px] rounded-xl overflow-hidden border border-slate-800 bg-slate-950">
        <APIProvider apiKey={apiKey} libraries={['marker']} language="en" region="US">
          <MapStatusObserver onQuotaExceeded={onQuotaExceeded} onStatusError={setMapError} />
          <GoogleMap
            mapId="DEMO_MAP_ID"
            defaultCenter={{ lat: 28, lng: 8 }}
            defaultZoom={2}
            gestureHandling="greedy"
            internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            style={{ width: '100%', height: '460px' }}
          >
            {regions.map((region) => (
              <RegionMarker
                key={region.id}
                region={region}
                isSelected={selectedRegionId === region.id}
                onSelect={handleSelect}
              />
            ))}
          </GoogleMap>
        </APIProvider>
      </div>
    </div>
  );
};
