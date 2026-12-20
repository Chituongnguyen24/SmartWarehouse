export type Zone = 'DRY' | 'COOL' | 'FROZEN';
const zones: Zone[] = ['DRY','COOL','FROZEN'];

export function zoneFor(slot: string, zone?: string): Zone | undefined {
  const value = zone?.toUpperCase();
  if (value === 'COLD' || value === 'COOL') return 'COOL';
  if (value === 'DRY' || value === 'FROZEN') return value;
  if (/(_CL-|COLD|COOL)/i.test(slot)) return 'COOL';
  if (/(_FR-|FROZEN)/i.test(slot)) return 'FROZEN';
  if (/(_DR-|DRY)/i.test(slot)) return 'DRY';
  const letter = slot.match(/(?:^|_|KỆ |SHELF-)([ABC])\d+/i)?.[1].toUpperCase();
  return letter === 'A' ? 'COOL' : letter === 'B' ? 'FROZEN' : letter === 'C' ? 'DRY' : undefined;
}

// The final two digits of a storage slot are the bin, not another rack.
// Use the two-column spacing of the warehouse 3D model. Unknown racks keep their own stop.
export function rackFor(slot: string, zone: Zone) {
  const code = slot.toUpperCase().trim();
  const match = code.match(/^(.*_(?:CL|FR|DR)-([A-Z]))-\d+$/);
  const rack = code.match(/^(.*?([ABC])(\d+))(?:-\d+| •.*)?$/);
  const shelf = match?.[1] || rack?.[1] || code.replace(/-SLOT-\d+$/,'');
  const n = match ? match[2].charCodeAt(0)-64 : Number(rack?.[3] || shelf.match(/SHELF-?(\d+)$/)?.[1]);
  const aisle = n || 1;
  const center = {COOL:-2,FROZEN:16,DRY:34}[zone];
  return {shelf, mapped:!!n, x:center + (aisle % 2 ? -3.8 : 3.8), z:Math.floor((aisle-1)/2)*6.5+2};
}

type Point = {x:number; z:number};
const dock = {x:15,z:0};
const distance = (a:Point,b:Point) => Math.abs(a.x-b.x) + Math.abs(a.z-b.z);

export function pickWaves<T extends {orderId:string; warehouse:string; zone:Zone; slot:string}>(lines:T[]) {
  type Stop = ReturnType<typeof rackFor> & {lines:T[]};
  const groups = new Map<string,{warehouse:string;zone:Zone;stops:Map<string,Stop>}>();
  for (const line of lines) {
    const {warehouse,zone,slot} = line;
    const id = warehouse + '/' + zone;
    if (!groups.has(id)) groups.set(id,{warehouse,zone,stops:new Map()});
    const stops = groups.get(id)!.stops;
    const rack = rackFor(slot,zone);
    if (!stops.has(rack.shelf)) stops.set(rack.shelf,{...rack,lines:[]});
    stops.get(rack.shelf)!.lines.push(line);
  }

  return [...groups].map(([id,{warehouse,zone,stops}]) => {
    const byOrder = new Map<string,Set<Stop>>();
    for (const stop of stops.values()) {
      for (const line of stop.lines) {
        if (!byOrder.has(line.orderId)) byOrder.set(line.orderId,new Set());
        byOrder.get(line.orderId)!.add(stop);
      }
      stop.lines.sort((a,b) => a.slot.localeCompare(b.slot, 'vi', {numeric:true}));
    }
    // Same dock, same distance metric and same heuristic for both scenarios.
    function route(input: Iterable<Stop>) {
      const remaining = [...input];
      const path:Stop[] = [];
      let at:Point = dock;
      let meters = 0;
      while (remaining.length) {
        remaining.sort((a,b) => distance(at,a)-distance(at,b) || a.shelf.localeCompare(b.shelf));
        const next = remaining.shift()!;
        path.push(next);
        meters += distance(at,next);
        at = next;
      }
      return {path, meters:meters + distance(at,dock)};
    }
    const combined = route(stops.values());
    const separate = [...byOrder.values()].map(route);
    return {id,warehouse,zone,orders:byOrder.size,stops:combined.path,
      mapped:combined.path.every(s => s.mapped),
      visitsBefore:separate.reduce((n,r) => n+r.path.length,0),
      metersBefore:separate.reduce((n,r) => n+r.meters,0),metersAfter:combined.meters};
  }).sort((a,b) => a.warehouse.localeCompare(b.warehouse) || zones.indexOf(a.zone)-zones.indexOf(b.zone));
}
