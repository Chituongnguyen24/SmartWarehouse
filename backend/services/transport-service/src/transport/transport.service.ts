import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { ProductService, StorageType } from '../product/product.service';

interface StopItem {
  sku?: string;
  productName?: string;
  unit?: string;
  quantity?: number;
  requestedQuantity?: number;
}

interface Stop {
  id: string;
  name: string;
  lat: number;
  lng: number;
  demand: number; // weight in kg
  volumeLiters?: number; // volume in liters
  items?: StopItem[];
  requiredVehicleType?: 'REFRIGERATED' | 'FROZEN' | 'NORMAL';
  pinnedDriverId?: string;
  isExistingPending?: boolean;
}

@Injectable()
export class TransportService {
  private readonly WAREHOUSE_COORDS: Record<string, { lat: number; lng: number }> = {
    'WH-006': { lat: 10.8385, lng: 106.6660 }, // Gò Vấp (350 Quang Trung)
    'WH-001': { lat: 10.8672, lng: 106.6412 }, // Quận 12 (Tân Thới Hiệp)
    'WH-002': { lat: 10.8504, lng: 106.7719 }, // TP. Thủ Đức
    'WH-003': { lat: 10.7925, lng: 106.6534 }, // Tân Bình (45 Trường Chinh)
    'WH-004': { lat: 10.7328, lng: 106.7196 }, // Quận 7 (Nguyễn Văn Linh)
    'WH-005': { lat: 10.8033, lng: 106.6997 }, // Bình Thạnh
    'WH-007': { lat: 10.7769, lng: 106.7009 }, // Quận 1
    'WH-008': { lat: 10.7554, lng: 106.6672 }, // Quận 5
  };

  private readonly specCache = new Map<
    string,
    { weightKg: number; volumeLiters: number; source: 'GEMINI' | 'HEURISTIC' }
  >();

  constructor(private readonly productService: ProductService) {}

  /**
   * 1. Gợi ý phân vùng lưu trữ (Zone Placement) khi nhập kho:
   * - Đọc thông số bảo quản (`storageType`, `minTemp`, `maxTemp`, `maxHumidity`) từ danh mục sản phẩm.
   * - Phân tuyến tự động về khu Khô (`DRY`), khu Mát (`COLD`) hoặc khu Đông lạnh (`FROZEN`).
   */
  async suggestZonePlacement(sku: string): Promise<any> {
    const product = await this.productService.findOneBySku(sku);

    if (!product) {
      throw new NotFoundException(`Sản phẩm với SKU '${sku}' không tồn tại trong hệ thống danh mục.`);
    }

    let zone = 'DRY';
    let suggestedLocation = 'DRY-A-01';
    let instructions = 'Bảo quản ở nhiệt độ phòng nơi khô ráo, thoáng mát.';

    const st = (product.storageType || '').toString().toUpperCase();
    if (st === 'COLD') {
      zone = 'COLD';
      suggestedLocation = 'COOL-A-01';
      instructions = `Duy trì dải nhiệt độ tiêu chuẩn từ ${product.minTemp ?? 0}°C đến ${product.maxTemp ?? 4}°C. Độ ẩm tối đa ${product.maxHumidity ?? 80}%.`;
    } else if (st === 'FROZEN') {
      zone = 'FROZEN';
      suggestedLocation = 'FROZEN-B-01';
      instructions = `Bảo quản đông lạnh sâu dưới ${product.maxTemp ?? -18}°C. Tránh tiếp xúc không khí ẩm.`;
    }

    return {
      sku,
      productName: product.name,
      recommendedZone: zone,
      suggestedLocation,
      environmentalRequirements: {
        minTemp: product.minTemp,
        maxTemp: product.maxTemp,
        maxHumidity: product.maxHumidity,
      },
      instructions,
    };
  }

  /**
   * 2. Lập lịch cửa nhập hàng (Inbound Dock Scheduling - Greedy Interval Scheduling):
   * - Kiểm tra xung đột thời gian chiếm dụng theo từng cửa nhập (`dock 1`, `dock 2`).
   * - Nếu cửa ưu tiên đang bận tại thời điểm đến, tự động chuyển sang cửa còn trống hoặc dời giờ sớm nhất tiếp theo.
   */
  getInboundSchedule(): any[] {
    const bookings = [
      { id: '1', supplier: 'Dalat Organic Farms', time: '08:00', durationMin: 60, status: 'Scheduled', dock: 1 },
      { id: '2', supplier: 'Vissan Meat JSC', time: '08:30', durationMin: 90, status: 'Scheduled', dock: 1 },
      { id: '3', supplier: 'Masan Consumer', time: '10:00', durationMin: 45, status: 'Scheduled', dock: 2 },
      { id: '4', supplier: 'CP Poultry Vietnam', time: '10:30', durationMin: 60, status: 'Scheduled', dock: 2 },
    ];

    const resolved = [];
    const dockOccupancy: Record<number, number> = { 1: 0, 2: 0 };

    for (const b of bookings) {
      const [hours, mins] = b.time.split(':').map(Number);
      const startMinutes = hours * 60 + mins;

      let assignedDock = b.dock;
      let actualStartMinutes = startMinutes;

      if (dockOccupancy[assignedDock] > startMinutes) {
        const altDock = assignedDock === 1 ? 2 : 1;
        if (dockOccupancy[altDock] <= startMinutes) {
          assignedDock = altDock;
        } else {
          actualStartMinutes = Math.min(dockOccupancy[assignedDock], dockOccupancy[altDock]);
          assignedDock = dockOccupancy[assignedDock] <= dockOccupancy[altDock] ? assignedDock : altDock;
        }
      }

      const endMinutes = actualStartMinutes + b.durationMin;
      dockOccupancy[assignedDock] = endMinutes;

      const adjHours = Math.floor(actualStartMinutes / 60).toString().padStart(2, '0');
      const adjMins = (actualStartMinutes % 60).toString().padStart(2, '0');

      resolved.push({
        ...b,
        assignedDock,
        adjustedTime: `${adjHours}:${adjMins}`,
        status: actualStartMinutes > startMinutes ? 'Rescheduled' : 'Confirmed',
      });
    }

    return resolved;
  }

  /**
   * 3. Gom nhóm lô hàng xuất kho theo khu vực kệ (Zone/Department Grouping):
   * - Phân loại các lô cần xuất vào 4 nhóm: Tươi sống, Đông lạnh, Bách hóa khô, Hóa phẩm & Gia dụng
   *   để nhân viên soạn hàng đi một lượt theo từng phân khu, giảm quãng đường di chuyển trong kho.
   */
  groupOutboundLots(lots: any[]): any {
    const departments: Record<string, any[]> = {
      'Tươi Sống (Fresh)': [],
      'Đông Lạnh (Frozen)': [],
      'Bách Hóa Khô (FMCG)': [],
      'Hóa Phẩm & Gia Dụng': [],
    };

    for (const lot of lots) {
      const cat = lot.category ? lot.category.toLowerCase() : '';
      if (cat.includes('thịt') || cat.includes('cá') || cat.includes('rau') || cat.includes('trái')) {
        departments['Tươi Sống (Fresh)'].push(lot);
      } else if (cat.includes('đông') || lot.storageType === 'FROZEN') {
        departments['Đông Lạnh (Frozen)'].push(lot);
      } else if (cat.includes('hóa') || cat.includes('tẩy') || cat.includes('dụng')) {
        departments['Hóa Phẩm & Gia Dụng'].push(lot);
      } else {
        departments['Bách Hóa Khô (FMCG)'].push(lot);
      }
    }

    return departments;
  }

  /**
   * Thuật toán Clarke-Wright Savings + 2-opt (CVRP Heuristic):
   * - Bước 1 (Khởi tạo): Mỗi điểm giao là một tuyến độc lập `Depot -> Stop_i -> Depot`.
   * - Bước 2 (Tính Savings): Với mỗi cặp `(i, j)`, tính quãng đường tiết kiệm được khi gộp 2 tuyến:
   *   `S(i, j) = d(Depot, i) + d(Depot, j) - d(i, j)`, sắp xếp giảm dần theo `S(i, j)`.
   * - Bước 3 (Gộp tuyến có ràng buộc): Chỉ gộp khi `i` là điểm cuối tuyến 1, `j` là điểm đầu tuyến 2,
   *   không vượt tải trọng (`vehicleCapacity` kg) và thể tích thùng (`vehicleVolumeCapacity` lít),
   *   đồng thời tôn trọng tài xế được ghim (`pinnedDriverId`) và ngưỡng bán kính 6.5 km.
   * - Bước 4 (2-opt Local Search): Đảo đoạn con trong từng tuyến để loại bỏ các chặng cắt chéo.
   */
  private runClarkeWrightSavings(
    stops: Stop[],
    vehicleCapacity: number,
    depot: { lat: number; lng: number; name: string },
    vehicleVolumeCapacity: number = 55,
  ): Array<{ stops: Stop[]; totalDemandKg: number; totalVolumeLiters: number; totalDistKm: number; pinnedDriverId?: string | null }> {
    if (stops.length === 0) return [];
    const dist = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) =>
      this.calculateHaversineKm(a.lat, a.lng, b.lat, b.lng);

    const depotDist = stops.map((s) => dist(depot, s));

    // Initialize 1 route per stop
    type CwRoute = { indices: number[]; demand: number; volume: number; pinnedDriverId?: string | null };
    const routes = new Map<number, CwRoute>();
    const routeOfStop = new Array<number>(stops.length);
    for (let i = 0; i < stops.length; i++) {
      routes.set(i, {
        indices: [i],
        demand: Number(stops[i].demand),
        volume: Number(stops[i].volumeLiters || stops[i].demand * 1.4),
        pinnedDriverId: stops[i].pinnedDriverId || null,
      });
      routeOfStop[i] = i;
    }

    // Compute Clarke-Wright savings: S(i, j) = d(0, i) + d(0, j) - d(i, j)
    const savings: Array<{ i: number; j: number; s: number }> = [];
    for (let i = 0; i < stops.length; i++) {
      for (let j = 0; j < stops.length; j++) {
        if (i === j) continue;
        const s = depotDist[i] + depotDist[j] - dist(stops[i], stops[j]);
        if (s > 0) savings.push({ i, j, s });
      }
    }
    savings.sort((a, b) => b.s - a.s);

    // Merge route ending at i with route starting at j if weight & volume capacity allow
    for (const { i, j } of savings) {
      const r1Id = routeOfStop[i];
      const r2Id = routeOfStop[j];
      if (r1Id === r2Id) continue;
      const r1 = routes.get(r1Id);
      const r2 = routes.get(r2Id);
      if (!r1 || !r2) continue;
      if (r1.indices[r1.indices.length - 1] !== i || r2.indices[0] !== j) continue;
      if (r1.pinnedDriverId && r2.pinnedDriverId && r1.pinnedDriverId !== r2.pinnedDriverId) continue;
      if ((r1.pinnedDriverId || r2.pinnedDriverId) && dist(stops[i], stops[j]) > 6.5) continue;
      if (r1.demand + r2.demand > vehicleCapacity) continue;
      if (r1.volume + r2.volume > vehicleVolumeCapacity) continue;

      const mergedIndices = [...r1.indices, ...r2.indices];
      r1.indices = mergedIndices;
      r1.demand = +(r1.demand + r2.demand).toFixed(2);
      r1.volume = +(r1.volume + r2.volume).toFixed(2);
      r1.pinnedDriverId = r1.pinnedDriverId || r2.pinnedDriverId || null;
      for (const idx of r2.indices) {
        routeOfStop[idx] = r1Id;
      }
      routes.delete(r2Id);
    }

    return Array.from(routes.values()).map((r) => {
      const routeStops = r.indices.map((idx) => stops[idx]);
      // 2-opt local search refinement (Haversine fallback)
      if (routeStops.length >= 2) {
        const calcTour = (arr: Stop[]) => {
          let total = dist(depot, arr[0]);
          for (let k = 1; k < arr.length; k++) total += dist(arr[k - 1], arr[k]);
          return total + dist(arr[arr.length - 1], depot);
        };
        let improved = true;
        let bestDist = calcTour(routeStops);
        while (improved) {
          improved = false;
          for (let i = 0; i < routeStops.length - 1; i++) {
            for (let j = i + 1; j < routeStops.length; j++) {
              const candidate = [
                ...routeStops.slice(0, i),
                ...routeStops.slice(i, j + 1).reverse(),
                ...routeStops.slice(j + 1),
              ];
              const d = calcTour(candidate);
              if (d + 1e-6 < bestDist) {
                routeStops.splice(0, routeStops.length, ...candidate);
                bestDist = d;
                improved = true;
              }
            }
          }
        }
      }

      let totalDistKm = dist(depot, routeStops[0]);
      for (let k = 1; k < routeStops.length; k++) {
        totalDistKm += dist(routeStops[k - 1], routeStops[k]);
      }
      totalDistKm += dist(routeStops[routeStops.length - 1], depot);
      return {
        stops: routeStops,
        totalDemandKg: r.demand,
        totalVolumeLiters: r.volume,
        totalDistKm,
        pinnedDriverId: r.pinnedDriverId || null,
      };
    });
  }

  /**
   * Ước lượng trọng lượng (kg) và thể tích (lít) cho 1 đơn vị sản phẩm bằng luật heuristic:
   * - Phân tích tên sản phẩm và đơn vị tính (`thùng`, `két`, `bao`, `kg`, `g`, `lốc`, `chai/hộp/vỉ`)
   *   khi chưa có cấu hình kích thước chi tiết hoặc làm phương án dự phòng nếu Gemini AI không phản hồi.
   */
  private estimateSingleUnitHeuristic(productName: string, unit: string): { weightKg: number; volumeLiters: number } {
    const name = (productName || '').toLowerCase();
    const u = (unit || '').toLowerCase();

    const gMatch = name.match(/(\d+(?:\.\d+)?)\s*(g|gr|gam|ml)\b/);
    const kgMatch = name.match(/(\d+(?:\.\d+)?)\s*(kg|l|lít|lit)\b/);

    if (u.includes('thùng') || u.includes('két')) {
      return { weightKg: 10.0, volumeLiters: 22.0 };
    }
    if (u.includes('bao')) {
      return { weightKg: 5.0, volumeLiters: 10.0 };
    }
    if (kgMatch) {
      const val = Number(kgMatch[1]);
      return { weightKg: +(val * 1.08).toFixed(2), volumeLiters: +(val * 1.35).toFixed(2) };
    }
    if (gMatch) {
      const kg = Number(gMatch[1]) / 1000;
      return { weightKg: +Math.max(0.15, kg * 1.1).toFixed(2), volumeLiters: +Math.max(0.25, kg * 1.45).toFixed(2) };
    }
    if (u.includes('lốc')) return { weightKg: 1.2, volumeLiters: 2.0 };
    if (u.includes('chai') || u.includes('hộp') || u.includes('vỉ')) return { weightKg: 0.6, volumeLiters: 0.9 };
    return { weightKg: 0.6, volumeLiters: 1.0 };
  }

  /**
   * Ước lượng tổng khối lượng & thể tích chiếm chỗ của từng đơn hàng (kết hợp Gemini AI + Cache + Heuristic):
   * - Gom các cặp `(sku, unit)` chưa có trong `specCache`, gọi Gemini `gemini-flash-lite-latest` (JSON mode)
   *   để ước lượng `weightKg` và `volumeLiters` cho 1 đơn vị.
   * - Nếu thiếu API key hoặc timeout, tự động chuyển sang `estimateSingleUnitHeuristic`.
   * - Cộng thêm phụ tải bao bì/thùng giữ nhiệt (`+0.3 kg`, `+2.5 lít`) cho mỗi đơn hàng.
   */
  private async estimateOrderLoadsWithGemini(stops: Stop[]): Promise<'GEMINI_AI' | 'UNIT_HEURISTIC'> {
    const toAsk = new Map<string, { key: string; sku: string; productName: string; unit: string }>();

    for (const s of stops) {
      for (const item of s.items || []) {
        const productName = String(item.productName || '').trim();
        const unit = String(item.unit || 'Món').trim();
        const sku = String(item.sku || productName).trim();
        const key = `${sku}::${unit}`.toLowerCase();
        if (productName && !this.specCache.has(key) && !toAsk.has(key)) {
          toAsk.set(key, { key, sku, productName, unit });
        }
      }
    }

    let usedGemini = false;
    const apiKey = process.env.GEMINI_API_KEY || '';
    if (toAsk.size > 0 && apiKey) {
      const catalogList = Array.from(toAsk.values());
      const prompt = `Ước lượng trọng lượng đóng gói thực tế (weightKg) và dung tích chiếm chỗ trong thùng xe máy (volumeLiters) cho MỖI 1 ĐƠN VỊ TÍNH (unit) của các sản phẩm siêu thị sau.
Trả về JSON array hợp lệ theo đúng schema: [{"key":"...","weightKg":0.5,"volumeLiters":0.8}].
Danh sách sản phẩm:
${JSON.stringify(catalogList.map((c) => ({ key: c.key, productName: c.productName, unit: c.unit })))}`;

      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ role: 'user', parts: [{ text: prompt }] }],
              generationConfig: {
                temperature: 0.1,
                responseMimeType: 'application/json',
              },
            }),
            signal: AbortSignal.timeout(4500),
          },
        );
        if (res.ok) {
          const data: any = await res.json();
          const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '[]';
          const parsed = JSON.parse(rawText);
          if (Array.isArray(parsed)) {
            for (const row of parsed) {
              const w = Number(row?.weightKg);
              const v = Number(row?.volumeLiters);
              if (row?.key && Number.isFinite(w) && w > 0 && Number.isFinite(v) && v > 0) {
                this.specCache.set(String(row.key).toLowerCase(), {
                  weightKg: +w.toFixed(2),
                  volumeLiters: +v.toFixed(2),
                  source: 'GEMINI',
                });
                usedGemini = true;
              }
            }
          }
        }
      } catch {
        // Fallback silently to unit heuristic
      }
    }

    for (const s of stops) {
      if (!s.items || s.items.length === 0) continue;
      let totalKg = 0;
      let totalLiters = 0;
      for (const item of s.items) {
        const productName = String(item.productName || '').trim();
        const unit = String(item.unit || 'Món').trim();
        const sku = String(item.sku || productName).trim();
        const key = `${sku}::${unit}`.toLowerCase();
        const qty = Math.max(1, Number(item.requestedQuantity || item.quantity || 1));

        let spec = this.specCache.get(key);
        if (!spec) {
          const h = this.estimateSingleUnitHeuristic(productName, unit);
          spec = { ...h, source: 'HEURISTIC' };
          this.specCache.set(key, spec);
        } else if (spec.source === 'GEMINI') {
          usedGemini = true;
        }
        totalKg += spec.weightKg * qty;
        totalLiters += spec.volumeLiters * qty;
      }
      // Cộng thêm trọng lượng & thể tích chiếm chỗ tối thiểu của 1 kiện hàng đóng gói (thùng carton / túi giữ nhiệt + đá gel)
      s.demand = +Math.max(0.8, totalKg + 0.3).toFixed(2);
      s.volumeLiters = +Math.max(4.5, totalLiters + 2.5).toFixed(2);
    }

    return usedGemini ? 'GEMINI_AI' : 'UNIT_HEURISTIC';
  }

  /**
   * Giải bài toán TSP (Traveling Salesman Problem) trên ma trận khoảng cách thực tế:
   * - Với số điểm `k <= 12`: Dùng quy hoạch động Held-Karp (`O(k^2 * 2^k)`) để tìm thứ tự tối ưu toàn cục.
   * - Với `k > 12`: Khởi tạo tham lam + tối ưu cục bộ bằng **2-opt** (đảo đoạn) và **Or-opt** (dời 1 điểm sang vị trí tốt hơn).
   * - Xét thêm điều kiện đảo chiều tuyến nếu điểm đầu gần kho hơn mà tổng quãng đường chênh lệch <= 3%.
   */
  private solveTspOrderOnMatrix(distMat: number[][], k: number): number[] {
    let order = Array.from({ length: k }, (_, idx) => idx + 1);
    const tourCost = (seq: number[]) => {
      let total = distMat[0][seq[0]];
      for (let t = 1; t < seq.length; t++) total += distMat[seq[t - 1]][seq[t]];
      return total + distMat[seq[seq.length - 1]][0];
    };

    if (k >= 2 && k <= 12) {
      // Exact Global Optimal TSP via Held-Karp DP (O(k^2 * 2^k), <5ms for k<=12)
      const numMasks = 1 << k;
      const dp = new Float64Array(numMasks * k).fill(Infinity);
      const parent = new Int8Array(numMasks * k).fill(-1);

      for (let i = 0; i < k; i++) {
        dp[(1 << i) * k + i] = distMat[0][i + 1];
      }

      for (let mask = 1; mask < numMasks; mask++) {
        for (let last = 0; last < k; last++) {
          if ((mask & (1 << last)) === 0) continue;
          const curCost = dp[mask * k + last];
          if (!Number.isFinite(curCost)) continue;
          for (let nxt = 0; nxt < k; nxt++) {
            if ((mask & (1 << nxt)) !== 0) continue;
            const nextMask = mask | (1 << nxt);
            const cand = curCost + distMat[last + 1][nxt + 1];
            const idx = nextMask * k + nxt;
            if (cand < dp[idx]) {
              dp[idx] = cand;
              parent[idx] = last;
            }
          }
        }
      }

      const fullMask = numMasks - 1;
      let bestEnd = 0;
      let bestTotal = Infinity;
      for (let last = 0; last < k; last++) {
        const cand = dp[fullMask * k + last] + distMat[last + 1][0];
        if (cand < bestTotal) {
          bestTotal = cand;
          bestEnd = last;
        }
      }

      const seq: number[] = [];
      let curMask = fullMask;
      let curLast = bestEnd;
      while (curLast !== -1) {
        seq.push(curLast + 1);
        const prev = parent[curMask * k + curLast];
        curMask ^= 1 << curLast;
        curLast = prev;
      }
      order = seq.reverse();
    } else if (k > 12) {
      let improved = true;
      let bestMeters = tourCost(order);
      while (improved) {
        improved = false;
        for (let i = 0; i < order.length - 1; i++) {
          for (let j = i + 1; j < order.length; j++) {
            const candidate = [
              ...order.slice(0, i),
              ...order.slice(i, j + 1).reverse(),
              ...order.slice(j + 1),
            ];
            const m = tourCost(candidate);
            if (m < bestMeters) {
              order = candidate;
              bestMeters = m;
              improved = true;
            }
          }
        }
        for (let i = 0; i < order.length; i++) {
          const node = order[i];
          const without = [...order.slice(0, i), ...order.slice(i + 1)];
          for (let pos = 0; pos <= without.length; pos++) {
            if (pos === i) continue;
            const candidate = [...without.slice(0, pos), node, ...without.slice(pos)];
            const m = tourCost(candidate);
            if (m < bestMeters) {
              order = candidate;
              bestMeters = m;
              improved = true;
            }
          }
        }
      }
    }

    // Prefer outward sweep (deliver closest to warehouse first) when reversed orientation is within 3%
    if (order.length >= 2) {
      const revOrder = [...order].reverse();
      const fwdDist = tourCost(order);
      const revDist = tourCost(revOrder);
      if (revDist <= fwdDist * 1.03 && distMat[0][revOrder[0]] < distMat[0][order[0]]) {
        order = revOrder;
      }
    }
    return order;
  }

  /**
   * Tối ưu thứ tự giao hàng bằng Goong Distance Matrix API (khoảng cách & thời gian đường bộ thực tế):
   * - Chia batch ma trận `origins x destinations <= 100` theo giới hạn API Goong (tối đa 25 điểm/tuyến).
   * - Chạy `solveTspOrderOnMatrix` trên ma trận mét thực tế để chọn lộ trình ngắn nhất,
   *   tính tổng `distanceKm` và `durationMinutes` (cộng 8 phút/điểm dừng giao hàng).
   */
  private async optimizeRouteWithGoong2Opt(
    depot: { lat: number; lng: number },
    routeStops: Stop[],
    vehicle: 'bike' | 'car' = 'bike',
  ): Promise<{
    optimizedStops: Stop[];
    distanceKm: number;
    durationMinutes: number;
    distanceSource: 'GOONG_DISTANCE_MATRIX';
  } | null> {
    if (routeStops.length === 0) return null;
    const apiKey = process.env.GOONG_API_KEY || '9ZLtEkemS6YgqbCVlt5yfFCl0VdvJIN57mCXRge6';
    const points = [depot, ...routeStops];
    if (points.length > 25) return null;

    const n = points.length;
    const destCoords = points.map((p) => `${p.lat},${p.lng}`).join('|');
    // Batch origins so origins_chunk * destinations <= 100 (Goong Distance Matrix element limit)
    const maxOriginsPerReq = Math.max(1, Math.floor(100 / n));

    try {
      const distMat: number[][] = Array.from({ length: n }, () => new Array(n).fill(0));
      const durMat: number[][] = Array.from({ length: n }, () => new Array(n).fill(0));

      const chunks: Array<{ start: number; coords: string }> = [];
      for (let start = 0; start < n; start += maxOriginsPerReq) {
        const slice = points.slice(start, start + maxOriginsPerReq);
        chunks.push({ start, coords: slice.map((p) => `${p.lat},${p.lng}`).join('|') });
      }

      const responses = await Promise.all(
        chunks.map(async (ch) => {
          const url = `https://rsapi.goong.io/DistanceMatrix?origins=${encodeURIComponent(ch.coords)}&destinations=${encodeURIComponent(destCoords)}&vehicle=${vehicle}&api_key=${encodeURIComponent(apiKey)}`;
          const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
          if (!res.ok) return null;
          const data: any = await res.json();
          return { start: ch.start, rows: data?.rows };
        }),
      );

      for (const r of responses) {
        if (!r || !Array.isArray(r.rows)) return null;
        for (let offset = 0; offset < r.rows.length; offset++) {
          const i = r.start + offset;
          for (let j = 0; j < n; j++) {
            if (i === j) continue;
            const elem = r.rows[offset]?.elements?.[j];
            if (!elem || elem.status !== 'OK' || typeof elem.distance?.value !== 'number') {
              return null;
            }
            distMat[i][j] = Number(elem.distance.value);
            durMat[i][j] = Number(elem.duration?.value || 0);
          }
        }
      }

      const order = this.solveTspOrderOnMatrix(distMat, routeStops.length);

      let totalMeters = distMat[0][order[0]];
      let totalSeconds = durMat[0][order[0]];
      for (let t = 1; t < order.length; t++) {
        totalMeters += distMat[order[t - 1]][order[t]];
        totalSeconds += durMat[order[t - 1]][order[t]];
      }
      totalMeters += distMat[order[order.length - 1]][0];
      totalSeconds += durMat[order[order.length - 1]][0];

      return {
        optimizedStops: order.map((ptIdx) => routeStops[ptIdx - 1]),
        distanceKm: Math.round((totalMeters / 1000) * 10) / 10,
        durationMinutes: Math.max(5, Math.round(totalSeconds / 60 + routeStops.length * 8)),
        distanceSource: 'GOONG_DISTANCE_MATRIX',
      };
    } catch {
      return null;
    }
  }

  /**
   * 4. Bộ giải VRP chính (Vehicle Routing Problem - Phiên bản Chuỗi Lạnh + Hợp nhất Một Chiều):
   * - Tách đơn thành 2 nhóm theo yêu cầu bảo quản: `coldStops` (Hàng lạnh/đông) và `ambientStops` (Hàng khô).
   * - Giải riêng `coldStops` trên đội xe lạnh (`Xe Máy Lạnh` / `Xe Tải Lạnh`) bằng `runClarkeWrightSavings`.
   * - Nếu `allowAmbientOnCold = true`: cho phép ghép thêm đơn khô vào xe lạnh còn dư tải/thể tích
   *   khi chi phí rẽ nhánh (`minDetour`) nhỏ hơn `85%` quãng đường chạy riêng một chuyến mới (hợp nhất một chiều;
   *   không bao giờ đẩy hàng lạnh sang xe thường).
   * - Giải phần `ambientStops` còn lại trên đội xe thường, gán tài xế theo tải trọng & thứ tự tuyến,
   *   sau đó tinh chỉnh thứ tự dừng từng tuyến bằng `optimizeRouteWithGoong2Opt` (fallback Haversine nếu Goong lỗi).
   */
  async solveVrp(
    stops: Stop[],
    vehicleCapacity: number = 30,
    drivers: any[] = [],
    vehicleVolumeCapacity: number = 55,
    allowAmbientOnCold: boolean = true,
  ): Promise<any> {
    const loadEstimateSource = await this.estimateOrderLoadsWithGemini(stops);

    for (const s of stops) {
      const dem = Number(s.demand);
      if (!Number.isFinite(dem) || dem <= 0) {
        throw new BadRequestException(`Khối lượng điểm giao "${s.name || s.id}" phải lớn hơn 0 kg`);
      }
      if (dem > vehicleCapacity) {
        throw new BadRequestException(`Điểm giao "${s.name || s.id}" (${dem} kg) vượt quá tải trọng tối đa của xe (${vehicleCapacity} kg)`);
      }
    }

    const isColdStop = (s: Stop) =>
      s.requiredVehicleType === 'REFRIGERATED' || s.requiredVehicleType === 'FROZEN';
    const isColdDriver = (d: any) => {
      const vt = String(d?.vehicleType || '').toUpperCase();
      return vt === 'REFRIGERATED' || vt === 'FROZEN' || vt.includes('LẠNH') || vt.includes('ĐÔNG');
    };

    const coldStops = stops.filter(isColdStop);
    const ambientStops = stops.filter((s) => !isColdStop(s));
    const coldDrivers = (drivers || []).filter(isColdDriver);
    const ambientDrivers = (drivers || []).filter((d) => !isColdDriver(d));

    if (coldStops.length > 0 && drivers && drivers.length > 0 && coldDrivers.length === 0) {
      throw new BadRequestException('Đơn hàng lạnh/đông bắt buộc phải điều phối phương tiện REFRIGERATED');
    }

    const depot = { ...this.WAREHOUSE_COORDS['WH-006'], name: 'Kho Gò Vấp (WH-006)' };
    const routes: any[] = [];
    let routeSeq = 1;

    // 1. Solve Cold-Chain routes first
    const coldSolved = this.runClarkeWrightSavings(coldStops, vehicleCapacity, depot, vehicleVolumeCapacity).map(
      (r) => ({ ...r, mergedAmbientStopsCount: 0 }),
    );

    // 2. One-way Cold-Chain Compatibility: merge ambient stops into under-utilized refrigerated routes along the same corridor
    let remainingAmbientStops = [...ambientStops];
    if (allowAmbientOnCold && coldSolved.length > 0 && remainingAmbientStops.length > 0) {
      const distKm = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) =>
        this.calculateHaversineKm(a.lat, a.lng, b.lat, b.lng);

      const unmerged: Stop[] = [];
      for (const aStop of remainingAmbientStops) {
        const aVol = Number(aStop.volumeLiters || aStop.demand * 1.4);
        const soloRoundTripKm = 2 * distKm(depot, aStop);
        let bestRouteIdx = -1;
        let bestExtraKm = Infinity;

        coldSolved.forEach((cr, rIdx) => {
          if (cr.totalDemandKg + aStop.demand > vehicleCapacity) return;
          if (cr.totalVolumeLiters + aVol > vehicleVolumeCapacity) return;

          // Find cheapest insertion edge in this cold route
          const chain = [depot, ...cr.stops, depot];
          let minDetour = Infinity;
          for (let e = 0; e < chain.length - 1; e++) {
            const detour = distKm(chain[e], aStop) + distKm(aStop, chain[e + 1]) - distKm(chain[e], chain[e + 1]);
            if (detour < minDetour) minDetour = detour;
          }
          if (minDetour < soloRoundTripKm * 0.85 && minDetour < bestExtraKm) {
            bestExtraKm = minDetour;
            bestRouteIdx = rIdx;
          }
        });

        if (bestRouteIdx >= 0) {
          const target = coldSolved[bestRouteIdx];
          target.stops.push(aStop);
          target.totalDemandKg = +(target.totalDemandKg + aStop.demand).toFixed(2);
          target.totalVolumeLiters = +(target.totalVolumeLiters + aVol).toFixed(2);
          target.totalDistKm = +(target.totalDistKm + Math.max(0, bestExtraKm)).toFixed(2);
          target.mergedAmbientStopsCount += 1;
        } else {
          unmerged.push(aStop);
        }
      }
      remainingAmbientStops = unmerged;
    }

    const appendSolvedFleet = async (
      solved: Array<{
        stops: Stop[];
        totalDemandKg: number;
        totalVolumeLiters: number;
        totalDistKm: number;
        mergedAmbientStopsCount?: number;
        pinnedDriverId?: string | null;
      }>,
      fleetDrivers: any[],
      fleetType: 'REFRIGERATED' | 'AMBIENT',
    ) => {
      const startSeq = routeSeq;
      routeSeq += solved.length;

      const usedDriverIds = new Set<string>();
      const preAssignedDrivers = solved.map((r) => {
        if (r.pinnedDriverId) {
          const pinned = fleetDrivers.find((d) => d.id === r.pinnedDriverId);
          if (pinned) {
            usedDriverIds.add(pinned.id);
            return pinned;
          }
        }
        return null;
      });

      const availableDrivers = fleetDrivers.filter((d) => !usedDriverIds.has(d.id));
      let availCursor = 0;

      const enriched = await Promise.all(
        solved.map(async (r, idx) => {
          const assignedDriver =
            preAssignedDrivers[idx] ||
            (availCursor < availableDrivers.length
              ? availableDrivers[availCursor++]
              : fleetDrivers.length > 0
              ? fleetDrivers[idx % fleetDrivers.length]
              : null);
          const defaultName =
            fleetType === 'REFRIGERATED' ? `Tài xế Xe Lạnh #${idx + 1}` : `Tài xế Xe Thường #${idx + 1}`;
          const roadMetrics = await this.optimizeRouteWithGoong2Opt(depot, r.stops, 'bike');
          let finalStops = roadMetrics ? roadMetrics.optimizedStops : r.stops;
          let fallbackDistKm = r.totalDistKm;

          if (!roadMetrics && r.stops.length >= 2) {
            const pts = [depot, ...r.stops];
            const havMat = pts.map((a) =>
              pts.map((b) => this.calculateHaversineKm(a.lat, a.lng, b.lat, b.lng)),
            );
            const seq = this.solveTspOrderOnMatrix(havMat, r.stops.length);
            finalStops = seq.map((ptIdx) => r.stops[ptIdx - 1]);
            fallbackDistKm = havMat[0][seq[0]];
            for (let t = 1; t < seq.length; t++) fallbackDistKm += havMat[seq[t - 1]][seq[t]];
            fallbackDistKm += havMat[seq[seq.length - 1]][0];
          }

          const capPct = Math.round((r.totalDemandKg / vehicleCapacity) * 100);
          const volPct = Math.round((r.totalVolumeLiters / vehicleVolumeCapacity) * 100);

          return {
            routeId: `ROUTE-${String(startSeq + idx).padStart(2, '0')}`,
            fleetType,
            assignedDriver: assignedDriver ? assignedDriver.name : defaultName,
            assignedDriverId: assignedDriver?.id || null,
            stopsCount: finalStops.length,
            mergedAmbientStopsCount: r.mergedAmbientStopsCount || 0,
            totalDemandKg: r.totalDemandKg,
            totalVolumeLiters: r.totalVolumeLiters,
            vehicleCapacityKg: vehicleCapacity,
            vehicleVolumeCapacityLiters: vehicleVolumeCapacity,
            capacityUtilizationPercent: capPct,
            volumeUtilizationPercent: volPct,
            isLowUtilization: Math.max(capPct, volPct) < 30,
            loadEstimateSource,
            estimatedDistanceKm: roadMetrics ? roadMetrics.distanceKm : Math.round(fallbackDistKm * 10) / 10,
            estimatedTimeMinutes: roadMetrics
              ? roadMetrics.durationMinutes
              : Math.round(fallbackDistKm * 3.5 + finalStops.length * 10),
            distanceSource: roadMetrics ? roadMetrics.distanceSource : 'HAVERSINE_FALLBACK',
            stops: finalStops.map((s, sIdx) => ({
              sequence: sIdx + 1,
              id: s.id,
              name: s.name,
              demandKg: s.demand,
              volumeLiters: s.volumeLiters || +(s.demand * 1.4).toFixed(2),
              requiredVehicleType: s.requiredVehicleType || 'NORMAL',
              lat: s.lat,
              lng: s.lng,
            })),
          };
        }),
      );
      routes.push(...enriched);
    };

    const ambientSolved = this.runClarkeWrightSavings(remainingAmbientStops, vehicleCapacity, depot, vehicleVolumeCapacity);
    await appendSolvedFleet(coldSolved, coldDrivers, 'REFRIGERATED');
    await appendSolvedFleet(ambientSolved, ambientDrivers, 'AMBIENT');

    return {
      algorithm: 'CLARKE_WRIGHT_SAVINGS',
      totalRoutes: routes.length,
      depot,
      vehicleCapacityKg: vehicleCapacity,
      vehicleVolumeCapacityLiters: vehicleVolumeCapacity,
      loadEstimateSource,
      routes,
    };
  }

  /**
   * Tính khoảng cách ước lượng đường bộ giữa 2 tọa độ GPS theo công thức Haversine (km):
   * - Nhân hệ số uốn lượn đường đô thị `1.35x` để sát thực tế mạng lưới giao thông TP.HCM.
   */
  private calculateHaversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
    const R = 6371; // Earth's radius in km
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos((lat1 * Math.PI) / 180) *
        Math.cos((lat2 * Math.PI) / 180) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    // 1.35x road winding multiplier for realistic urban road network in HCMC
    return R * c * 1.35;
  }

  /**
   * 5. Gom nhóm nhanh đơn xuất kho theo từng kho (Batch Grouping):
   * - Nhóm đơn theo `warehouseCode`, cắt mỗi chuyến tối đa 5 đơn và tính tổng quãng đường GPS khép kín từ kho -> các điểm -> kho.
   */
  async optimizeBatch(orders: any[]): Promise<any[]> {
    if (!orders || orders.length === 0) return [];

    const grouped = orders.reduce((acc, order) => {
      const wh = order.warehouseCode || 'WH-006';
      if (!acc[wh]) acc[wh] = [];
      acc[wh].push(order);
      return acc;
    }, {} as Record<string, any[]>);

    const routes: any[] = [];
    for (const wh of Object.keys(grouped)) {
      const whOrders = grouped[wh];
      const whCoord = this.WAREHOUSE_COORDS[wh] || this.WAREHOUSE_COORDS['WH-006'];
      const CAPACITY = 5; // Tối đa 5 đơn / xe

      for (let i = 0; i < whOrders.length; i += CAPACITY) {
        const batch = whOrders.slice(i, i + CAPACITY);

        // Tính khoảng cách GPS thực tế từ kho qua từng điểm giao hàng
        let totalKm = 0;
        let currentPos = { lat: whCoord.lat, lng: whCoord.lng };

        for (const order of batch) {
          const oLat = Number(order.deliveryLat || order.lat || order.destinationLat);
          const oLng = Number(order.deliveryLng || order.lng || order.destinationLng);

          if (oLat && oLng && !isNaN(oLat) && !isNaN(oLng)) {
            totalKm += this.calculateHaversineKm(currentPos.lat, currentPos.lng, oLat, oLng);
            currentPos = { lat: oLat, lng: oLng };
          } else {
            // Ước tính khoảng cách chặng đô thị trung bình (3.5 km) nếu đơn chưa gắn tọa độ
            totalKm += 3.5;
          }
        }

        // Chặng quay về kho
        totalKm += this.calculateHaversineKm(currentPos.lat, currentPos.lng, whCoord.lat, whCoord.lng);
        const roundedKm = Math.max(3.0, Number(totalKm.toFixed(1)));

        routes.push({
          id: `ROUTE-${wh}-${Date.now().toString().slice(-4)}${i}`,
          warehouseCode: wh,
          orders: batch,
          totalDistanceKm: roundedKm.toFixed(1),
          status: 'PENDING_DISPATCH',
        });
      }
    }
    return routes;
  }

  // 6. Báo giá đối tác vận chuyển 3PL (GHN / Ahamove)
  // async get3plQuote(routeInfo: any): Promise<any[]> {
  //   const distance = parseFloat(routeInfo.totalDistanceKm || '10');
  //   const orderCount = routeInfo.orders?.length || 1;

  //   // GHN: Giao tiêu chuẩn
  //   const ghnPrice = 15000 + distance * 4000 + orderCount * 5000;

  //   // Ahamove: Giao siêu tốc bảo quản nhiệt độ
  //   const ahamovePrice = 25000 + distance * 6000 + orderCount * 5000;

  //   return [
  //     {
  //       provider: 'GHN',
  //       name: 'Giao Hàng Nhanh',
  //       serviceType: 'Chuẩn (1-2 ngày)',
  //       price: Math.round(ghnPrice),
  //       estimatedTime: '24-48 giờ',
  //     },
  //     {
  //       provider: 'AHAMOVE',
  //       name: 'Ahamove',
  //       serviceType: 'Siêu Tốc (2-4 giờ)',
  //       price: Math.round(ahamovePrice),
  //       estimatedTime: '2-4 giờ',
  //     },
  //   ];
  // }
}
