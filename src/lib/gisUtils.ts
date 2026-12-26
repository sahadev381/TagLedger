// FTTH GIS mapping math, TIA-598 fiber colors, OTDR fault interpolation & KML/GeoJSON export

import {GisCableRecord, GisLatLng, GisNodeRecord} from '../types';

export const TIA_598_COLORS: {name: string; hex: string; textDark?: boolean}[] = [
  {name: 'Blue', hex: '#2563EB'},
  {name: 'Orange', hex: '#EA580C'},
  {name: 'Green', hex: '#16A34A'},
  {name: 'Brown', hex: '#854D0E'},
  {name: 'Slate', hex: '#64748B'},
  {name: 'White', hex: '#F1F5F9', textDark: true},
  {name: 'Red', hex: '#DC2626'},
  {name: 'Black', hex: '#0F172A'},
  {name: 'Yellow', hex: '#EAB308', textDark: true},
  {name: 'Violet', hex: '#7C3AED'},
  {name: 'Rose', hex: '#EC4899'},
  {name: 'Aqua', hex: '#06B6D4'},
];

const EARTH_RADIUS_M = 6371000;

export function haversineMeters(a: GisLatLng, b: GisLatLng): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function polylineLengthMeters(path: GisLatLng[]): number {
  if (path.length < 2) return 0;
  let total = 0;
  for (let i = 1; i < path.length; i++) {
    total += haversineMeters(path[i - 1], path[i]);
  }
  return Math.round(total);
}

/**
 * Given a fiber polyline path and an OTDR fault distance from vertex 0,
 * return the exact interpolated GPS coordinate along the cable span.
 */
export function pointAtDistanceAlongPath(path: GisLatLng[], distanceM: number): GisLatLng | null {
  if (path.length === 0) return null;
  if (distanceM <= 0 || path.length === 1) return path[0];
  let traveled = 0;
  for (let i = 1; i < path.length; i++) {
    const segLen = haversineMeters(path[i - 1], path[i]);
    if (traveled + segLen >= distanceM && segLen > 0) {
      const ratio = (distanceM - traveled) / segLen;
      return {
        lat: Number((path[i - 1].lat + (path[i].lat - path[i - 1].lat) * ratio).toFixed(6)),
        lng: Number((path[i - 1].lng + (path[i].lng - path[i - 1].lng) * ratio).toFixed(6)),
      };
    }
    traveled += segLen;
  }
  return path[path.length - 1];
}

export function formatDistance(meters: number): string {
  if (meters >= 1000) return `${(meters / 1000).toFixed(2)} km`;
  return `${Math.round(meters)} m`;
}

export function parseCoreAssignments(raw?: string): Record<number, string> {
  const map: Record<number, string> = {};
  if (!raw) return map;
  for (const part of raw.split(';')) {
    const idx = part.indexOf(':');
    if (idx <= 0) continue;
    const coreNum = Number(part.slice(0, idx).trim());
    const label = part.slice(idx + 1).trim();
    if (Number.isInteger(coreNum) && coreNum >= 1 && coreNum <= 288 && label) {
      map[coreNum] = label;
    }
  }
  return map;
}

export function serializeCoreAssignments(map: Record<number, string>): string {
  return Object.entries(map)
    .filter(([, v]) => v.trim().length > 0)
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([k, v]) => `${k}:${v.replace(/[;:]/g, ' ').trim()}`)
    .join(';')
    .slice(0, 600);
}

/** Collect all descendant node IDs starting from a parent node (for outage blast-radius trace). */
export function getDescendantNodes(rootId: string, nodes: GisNodeRecord[]): GisNodeRecord[] {
  const childrenByParent: Record<string, GisNodeRecord[]> = {};
  for (const n of nodes) {
    if (!n.parentNodeId) continue;
    if (!childrenByParent[n.parentNodeId]) childrenByParent[n.parentNodeId] = [];
    childrenByParent[n.parentNodeId].push(n);
  }
  const visited = new Set<string>([rootId]);
  const result: GisNodeRecord[] = [];
  const queue: string[] = [rootId];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const child of childrenByParent[cur] || []) {
      if (visited.has(child.id)) continue;
      visited.add(child.id);
      result.push(child);
      queue.push(child.id);
    }
  }
  return result;
}

/** Collect ancestor chain IDs (for upstream POP/OLT trace). */
export function getAncestorIds(nodeId: string, nodesById: Record<string, GisNodeRecord>): string[] {
  const ids: string[] = [];
  const seen = new Set<string>([nodeId]);
  let cur = nodesById[nodeId]?.parentNodeId;
  while (cur && !seen.has(cur) && nodesById[cur]) {
    seen.add(cur);
    ids.push(cur);
    cur = nodesById[cur].parentNodeId;
  }
  return ids;
}

export function buildGeoJson(nodes: GisNodeRecord[], cables: GisCableRecord[]): string {
  const features = [
    ...nodes.map((n) => ({
      type: 'Feature',
      geometry: {type: 'Point', coordinates: [n.lng, n.lat]},
      properties: {
        id: n.id,
        code: n.code,
        label: n.label,
        nodeType: n.nodeType,
        status: n.status,
        ponPort: n.ponPort || '',
        splitterRatio: n.splitterRatio || '',
        portsTotal: n.portsTotal ?? null,
        portsUsed: n.portsUsed ?? null,
        opticalDbm: n.opticalDbm ?? null,
        subscriberId: n.subscriberId || '',
        notes: n.notes,
      },
    })),
    ...cables.map((c) => ({
      type: 'Feature',
      geometry: {
        type: 'LineString',
        coordinates: c.path.map((p) => [p.lng, p.lat]),
      },
      properties: {
        id: c.id,
        code: c.code,
        label: c.label,
        tier: c.tier,
        installType: c.installType,
        coreCount: c.coreCount,
        lengthMeters: c.lengthMeters,
        status: c.status,
        faultDistanceM: c.faultDistanceM ?? null,
        drumTag: c.drumTag || '',
        notes: c.notes,
      },
    })),
  ];
  return JSON.stringify({type: 'FeatureCollection', features}, null, 2);
}

function escapeXml(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildKml(nodes: GisNodeRecord[], cables: GisCableRecord[]): string {
  const nodePlacemarks = nodes
    .map(
      (n) => `  <Placemark>
    <name>${escapeXml(`${n.code} — ${n.label}`)}</name>
    <description>${escapeXml(
      `Type: ${n.nodeType.toUpperCase()} | Status: ${n.status}${n.ponPort ? ` | PON: ${n.ponPort}` : ''}${n.splitterRatio ? ` | Splitter: ${n.splitterRatio}` : ''}${typeof n.opticalDbm === 'number' ? ` | RX: ${n.opticalDbm} dBm` : ''}`
    )}</description>
    <Point><coordinates>${n.lng},${n.lat},0</coordinates></Point>
  </Placemark>`
    )
    .join('\n');

  const cablePlacemarks = cables
    .map(
      (c) => `  <Placemark>
    <name>${escapeXml(`${c.code} (${c.coreCount}F ${c.tier})`)}</name>
    <description>${escapeXml(
      `${c.label} | ${formatDistance(c.lengthMeters)} | ${c.installType} | Status: ${c.status}`
    )}</description>
    <LineString><coordinates>${c.path.map((p) => `${p.lng},${p.lat},0`).join(' ')}</coordinates></LineString>
  </Placemark>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
<Document>
  <name>TagLedger FTTH GIS Network</name>
${nodePlacemarks}
${cablePlacemarks}
</Document>
</kml>`;
}

export function triggerFileDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], {type: mimeType});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
