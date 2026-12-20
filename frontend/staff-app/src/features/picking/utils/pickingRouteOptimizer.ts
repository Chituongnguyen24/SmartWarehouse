import { pickWaves } from '../../../../../../shared/pick-path';
import { PickingItem } from '@/types';

export interface RouteWaypoint {
  shelf: string;
  zone: 'DRY' | 'COOL' | 'FROZEN';
  x: number;
  z: number;
  sequence: number;
  items: PickingItem[];
}

export interface OptimizedRouteResult {
  orderedItems: PickingItem[];
  waypoints: RouteWaypoint[];
  totalDistanceMeters: number;
  visitsBefore:number;
  metersBefore:number;
  mapped:boolean;
  estimatedMinutes: number;
  distanceSavedPercent: number;
  zoneBreakdown: {
    dryCount: number;
    coolCount: number;
    frozenCount: number;
  };
}

/**
 * Maps a shelf string (e.g. 'Kệ A1 • Tầng 2 Cột 4', 'Kệ B3', 'Kệ C6 • Tầng 4 Cột 4', 'dry-shelf-16-slot-4')
 * to 2D warehouse coordinates (x, z) in meters matching the 3D scene.
 */
export function getShelfCoordinates(shelfStr: string, zone?: 'DRY' | 'COOL' | 'FROZEN'): { x: number; z: number; aisle: number; bay: number } {
  const str = (shelfStr || '').toLowerCase();

  // 1. Correct Zone Detection: A = COOL, B = FROZEN, C = DRY
  let detectedZone: 'DRY' | 'COOL' | 'FROZEN' = zone || 'DRY';
  if (zone === 'COOL' || /kệ\s*a|cool|cld|cold|mát|lạnh/i.test(str)) {
    detectedZone = 'COOL';
  } else if (zone === 'FROZEN' || /kệ\s*b|frozen|frz|đông|hầm/i.test(str)) {
    detectedZone = 'FROZEN';
  } else if (zone === 'DRY' || /kệ\s*c|dry|khô/i.test(str)) {
    detectedZone = 'DRY';
  }

  // Zone 3D X-offset matching Mobile3DWarehouseView: COOL (x = -2), FROZEN (x = 16), DRY (x = 34)
  let zoneCenterX = 34; // DRY
  if (detectedZone === 'COOL') zoneCenterX = -2;
  else if (detectedZone === 'FROZEN') zoneCenterX = 16;

  // Extract Rack Number (1..10) and Column Number (1..8)
  const rackMatch = str.match(/(?:kệ\s*[a-c]|shelf-?)([0-9]+)/i) || str.match(/[a-c]([0-9]+)/i);
  const colMatch = str.match(/cột\s*([0-9]+)/i) || str.match(/slot[-_ ]*([0-9]+)/i) || str.match(/ô\s*([0-9]+)/i);

  const rackNum = rackMatch && rackMatch[1] ? parseInt(rackMatch[1], 10) : 1;
  const colNum = colMatch && colMatch[1] ? parseInt(colMatch[1], 10) : 1;

  // 2 Aisles per zone: Left colIdx = 0 (-3.8m), Right colIdx = 1 (+3.8m)
  const colIdx = (rackNum - 1) % 2;
  const rowIdx = Math.floor((rackNum - 1) / 2);

  const x = zoneCenterX + (colIdx === 0 ? -3.8 : 3.8);
  const z = rowIdx * 6.5 + 2;

  return { x, z, aisle: rackNum, bay: colNum };
}

export function optimizePickingRoute(items: PickingItem[]): OptimizedRouteResult {
  const groups = pickWaves(items.map(item => ({
    item, warehouse:item.warehouseCode || '', zone:item.zone, orderId:item.orderId, slot:item.location || item.shelfLocation,
  })));
  const stops = groups.flatMap(g => g.stops.map(stop => ({...stop,zone:g.zone})));
  const waypoints = stops.map((s,index) => ({
    shelf:s.shelf, zone:s.zone, x:s.x, z:s.z, sequence:index+1, items:s.lines.map(line => line.item),
  }));
  const metersBefore = groups.reduce((n,g) => n+g.metersBefore,0);
  const meters = groups.reduce((n,g) => n+g.metersAfter,0);
  return {
    orderedItems:waypoints.flatMap(w => w.items), waypoints,
    mapped:groups.every(g => g.mapped),
    visitsBefore:groups.reduce((n,g) => n+g.visitsBefore,0),
    metersBefore:Math.round(metersBefore), totalDistanceMeters:Math.round(meters),
    distanceSavedPercent:metersBefore ? Math.round(100*(1-meters/metersBefore)) : 0,
    estimatedMinutes:Math.round((meters/70 + items.length*25/60)*10)/10,
    zoneBreakdown:{
      dryCount:items.filter(i => i.zone === 'DRY').length,
      coolCount:items.filter(i => i.zone === 'COOL').length,
      frozenCount:items.filter(i => i.zone === 'FROZEN').length,
    },
  };
}
