// Free map fallback for the FTTH GIS tab: Leaflet + OpenStreetMap/Esri tiles,
// used when no Google Maps API key is configured. Mirrors the interactions of
// the Google Maps canvas (click to add/draw, select nodes and cables).
import React, {useEffect, useRef} from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {renderToStaticMarkup} from 'react-dom/server';
import {Box, Boxes, GitMerge, Network, RadioTower, Router, Server, UtilityPole} from 'lucide-react';
import {
  GisCableRecord,
  GisLatLng,
  GisNodeRecord,
  GisNodeType,
  GIS_CABLE_META,
  GIS_NODE_META,
} from '../types';

// Device-style icon per GIS node type (same set everywhere on the map).
const NODE_ICON: Record<GisNodeType, React.ComponentType<{size?: number; strokeWidth?: number}>> = {
  pop: RadioTower,
  olt: Server,
  fdc: Boxes,
  fat: Box,
  joint: GitMerge,
  pole: UtilityPole,
  onu: Router,
  switch: Network,
};

const iconSvgCache = new Map<GisNodeType, string>();

function iconSvg(type: GisNodeType): string {
  const cached = iconSvgCache.get(type);
  if (cached) return cached;
  const Icon = NODE_ICON[type] || Box;
  const svg = renderToStaticMarkup(<Icon size={14} strokeWidth={2.4} />);
  iconSvgCache.set(type, svg);
  return svg;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function makeNodeIcon(node: GisNodeRecord, selected: boolean): L.DivIcon {
  const meta = GIS_NODE_META[node.nodeType];
  const ring = selected
    ? '#0F172A'
    : node.status === 'los'
      ? '#B91C1C'
      : node.status === 'degraded'
        ? '#B45309'
        : '#FFFFFF';
  const showLabel = node.nodeType !== 'pole' || selected;
  return L.divIcon({
    className: 'tagledger-gis-node-icon',
    html: `
      <div style="position:relative;width:26px;height:26px;">
        <div style="position:absolute;inset:0;border-radius:8px;border:2px solid ${ring};background:${meta.color};color:#fff;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 4px rgba(15,23,42,.35);">
          ${iconSvg(node.nodeType)}
        </div>
        ${
          showLabel
            ? `<span style="position:absolute;top:28px;left:50%;transform:translateX(-50%);padding:0 3px;border-radius:3px;background:rgba(15,23,42,.82);color:#fff;font:600 9px/1.4 ui-monospace,monospace;white-space:nowrap;">${escapeHtml(node.code)}</span>`
            : ''
        }
      </div>`,
    iconSize: [26, 26],
    iconAnchor: [13, 13],
  });
}

export type GisMapType = 'roadmap' | 'satellite' | 'hybrid';

interface GisLeafletMapProps {
  nodes: GisNodeRecord[];
  cables: GisCableRecord[];
  center: GisLatLng;
  mapType: GisMapType;
  showCoverageCircles: boolean;
  selectedNodeId: string | null;
  selectedCableId: string | null;
  draftPath: GisLatLng[];
  fitSignal: number;
  panTarget: GisLatLng | null;
  onMapClick: (latLng: GisLatLng) => void;
  onNodeClick: (node: GisNodeRecord) => void;
  onCableClick: (cable: GisCableRecord) => void;
}

const TILE_CONFIG: Record<GisMapType, {url: string; attribution: string; subdomains?: string}> = {
  roadmap: {
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    subdomains: 'abc',
  },
  satellite: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri',
  },
  hybrid: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri',
  },
};

export const GisLeafletMap: React.FC<GisLeafletMapProps> = ({
  nodes,
  cables,
  center,
  mapType,
  showCoverageCircles,
  selectedNodeId,
  selectedCableId,
  draftPath,
  fitSignal,
  panTarget,
  onMapClick,
  onNodeClick,
  onCableClick,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileRef = useRef<L.TileLayer | null>(null);
  const overlayRef = useRef<L.LayerGroup | null>(null);
  const handlersRef = useRef({onMapClick, onNodeClick, onCableClick});
  handlersRef.current = {onMapClick, onNodeClick, onCableClick};

  // Init once.
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {zoomControl: true}).setView(
      [center.lat, center.lng],
      13
    );
    overlayRef.current = L.layerGroup().addTo(map);
    map.on('click', (e: L.LeafletMouseEvent) => {
      handlersRef.current.onMapClick({lat: e.latlng.lat, lng: e.latlng.lng});
    });
    mapRef.current = map;
    const t = window.setTimeout(() => map.invalidateSize(), 60);
    return () => {
      window.clearTimeout(t);
      map.remove();
      mapRef.current = null;
      overlayRef.current = null;
      tileRef.current = null;
    };
    // Center is only the initial view; later moves use pan/fit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Basemap tiles follow the map type selector.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileRef.current) map.removeLayer(tileRef.current);
    const cfg = TILE_CONFIG[mapType];
    tileRef.current = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      subdomains: cfg.subdomains || 'abc',
      maxZoom: 19,
    }).addTo(map);
  }, [mapType]);

  // Redraw nodes, cables, coverage circles and the draft path.
  useEffect(() => {
    const group = overlayRef.current;
    if (!group) return;
    group.clearLayers();

    if (showCoverageCircles) {
      for (const n of nodes) {
        if (
          (n.nodeType === 'fat' || n.nodeType === 'fdc') &&
          typeof n.coverageRadiusM === 'number' &&
          n.coverageRadiusM > 0
        ) {
          L.circle([n.lat, n.lng], {
            radius: n.coverageRadiusM,
            color: GIS_NODE_META[n.nodeType].color,
            weight: 1,
            opacity: 0.4,
            fillOpacity: 0.06,
          }).addTo(group);
        }
      }
    }

    for (const cable of cables) {
      if (!Array.isArray(cable.path) || cable.path.length < 2) continue;
      const meta = GIS_CABLE_META[cable.tier];
      const color =
        cable.status === 'cut' ? '#DC2626' : cable.status === 'degraded' ? '#D97706' : meta.color;
      const line = L.polyline(
        cable.path.map((p) => [p.lat, p.lng] as [number, number]),
        {
          color,
          weight: selectedCableId === cable.id ? meta.weight + 3 : meta.weight,
          opacity: 0.85,
        }
      ).addTo(group);
      line.bindTooltip(`${cable.code} · ${cable.label}`, {sticky: true});
      line.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        handlersRef.current.onCableClick(cable);
      });
    }

    for (const node of nodes) {
      const meta = GIS_NODE_META[node.nodeType];
      const selected = selectedNodeId === node.id;
      const marker = L.marker([node.lat, node.lng], {icon: makeNodeIcon(node, selected)}).addTo(group);
      marker.bindTooltip(`${meta.label} · ${node.code}`, {direction: 'top', offset: [0, -14]});
      marker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        handlersRef.current.onNodeClick(node);
      });
    }

    if (draftPath.length >= 2) {
      L.polyline(
        draftPath.map((p) => [p.lat, p.lng] as [number, number]),
        {color: '#15803D', weight: 4, dashArray: '6 6'}
      ).addTo(group);
    }
    for (const p of draftPath) {
      L.circleMarker([p.lat, p.lng], {
        radius: 5,
        color: '#15803D',
        weight: 2,
        fillColor: '#FFFFFF',
        fillOpacity: 1,
      }).addTo(group);
    }
  }, [nodes, cables, showCoverageCircles, selectedNodeId, selectedCableId, draftPath]);

  // "Fit to network" trigger.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const points: [number, number][] = [
      ...nodes.map((n) => [n.lat, n.lng] as [number, number]),
      ...cables.flatMap((c) => (c.path || []).map((p) => [p.lat, p.lng] as [number, number])),
    ];
    if (points.length === 0) return;
    map.fitBounds(L.latLngBounds(points).pad(0.15), {maxZoom: 17});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitSignal]);

  // "Pan to node/cable" trigger.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !panTarget) return;
    map.setView([panTarget.lat, panTarget.lng], Math.max(map.getZoom(), 16));
  }, [panTarget]);

  return <div ref={containerRef} className="w-full h-full min-h-[420px] z-0" />;
};
