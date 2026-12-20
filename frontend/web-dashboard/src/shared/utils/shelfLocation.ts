/**
 * Chuẩn hóa mã vị trí kệ thực tế từ chuỗi `location` của lô hàng trong DB.
 * Đồng bộ quy ước giữa 3D Digital Twin, Quản lý tồn kho và Staff App:
 * - Kho Mát (COOL/COLD): A1..A8
 * - Kho Đông (FROZEN): B1..B8
 * - Kho Khô (DRY): C1..C10
 */
export function resolveRackCode(rawLoc?: string, zone?: string): string | null {
  const raw = String(rawLoc || '').toUpperCase().trim();
  if (!raw) return null;
  const bin = /^WH-\d+_(CL|FR|DR)-([A-Z])-\d+$/.exec(raw);
  if (bin) return ({CL:'A',FR:'B',DR:'C'}[bin[1]] || '') + (bin[2].charCodeAt(0)-64);

  // 1. Dạng prefix khu vực + shelf-N (vd: cold-shelf-03, cool-shelf-2, frozen-shelf-04, dry-shelf-1)
  const coldMatch = raw.match(/(?:COOL|CLD|COLD|KHO\s*MÁT|LẠNH)[-_ ]*SHELF[-_ ]*0?(\d+)/i);
  if (coldMatch) {
    const n = parseInt(coldMatch[1], 10);
    return `A${((n - 1) % 8) + 1}`;
  }

  const frozenMatch = raw.match(/(?:FROZEN|FRZ|ĐÔNG|HẦM)[-_ ]*SHELF[-_ ]*0?(\d+)/i);
  if (frozenMatch) {
    const n = parseInt(frozenMatch[1], 10);
    return `B${((n - 1) % 8) + 1}`;
  }

  const dryMatch = raw.match(/(?:DRY|KHO\s*KHÔ)[-_ ]*SHELF[-_ ]*0?(\d+)/i);
  if (dryMatch) {
    const n = parseInt(dryMatch[1], 10);
    return `C${((n - 1) % 10) + 1}`;
  }

  // 2. Dạng mã chữ + số trực tiếp (vd: A1, A3, A-03, Kệ A3, shelf-B2, C10, A3-T1)
  const direct = raw.match(/(?:^|[^A-Z0-9])(?:KỆ|KE|SHELF)?[-_ ]*([ABC])[-_ ]*0?(\d{1,2})(?=$|[^0-9])/i);
  if (direct) {
    return `${direct[1].toUpperCase()}${parseInt(direct[2], 10)}`;
  }

  // 3. Dạng generic shelf-N (không có prefix khu vực) -> suy theo zone nếu có
  const genericShelf = raw.match(/(?:^|[^A-Z0-9])SHELF[-_ ]*0?(\d+)(?=$|[^0-9])/i);
  if (genericShelf) {
    const n = parseInt(genericShelf[1], 10);
    const z = (zone || '').toUpperCase();
    if (z === 'FROZEN') return `B${((n - 1) % 8) + 1}`;
    if (z === 'DRY') return `C${((n - 1) % 10) + 1}`;
    return `A${((n - 1) % 8) + 1}`;
  }

  return null;
}
