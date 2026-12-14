import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { VectorStoreService } from './vector-store.service';

export interface ProductCatalogItem {
  id: string;
  sku: string;
  name: string;
  category: string;
  price: number;
  originalPrice?: number;
  unit: string;
  imageUrl?: string;
  stock: number;
}

export interface AiReplyResult {
  text: string;
  handoffRequested: boolean;
  handoffReason?: string;
  productCard?: ProductCatalogItem;
  quickOptions?: string[];
}

export interface OpsActionRoute {
  label: string;
  path: string;
  color: string;
}

export interface OpsReplyResult {
  text: string;
  suggestedRoutes: OpsActionRoute[];
  usedTools: string[];
}

@Injectable()
export class GeminiChatService {
  private readonly logger = new Logger(GeminiChatService.name);
  private readonly apiKey: string;
  private readonly models = ['gemini-flash-lite-latest', 'gemini-3.1-flash-lite-preview'];
  private productCache: ProductCatalogItem[] = [];
  private lastCacheTime = 0;

  constructor(
    private readonly config: ConfigService,
    private readonly vectorStore: VectorStoreService,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {
    this.apiKey =
      this.config.get<string>('GEMINI_API_KEY') ||
      process.env.GEMINI_API_KEY ||
      '';
  }

  /**
   * Làm sạch triệt để mọi ký tự Markdown (** / * / __ / ` / ###) để không bao giờ xuất hiện trên UI
   */
  sanitizePlainText(text: string): string {
    if (!text) return '';
    return text
      .replace(/\*\*(.*?)\*\*/gs, '$1')
      .replace(/__(.*?)__/gs, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/^\s*#{1,6}\s+/gm, '')
      .replace(/(^|\s)\*([^\s*][^*]*?)\*(?=\s|[.,;:!?]|$)/g, '$1$2')
      .replace(/\*\*/g, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  private async getFreshProducts(): Promise<ProductCatalogItem[]> {
    const now = Date.now();
    if (this.productCache.length > 0 && now - this.lastCacheTime < 300000) {
      return this.productCache;
    }
    try {
      const res = await fetch('http://127.0.0.1:3010/products?limit=500', {
        signal: AbortSignal.timeout(4000),
      });
      if (res.ok) {
        const data = await res.json();
        const items = Array.isArray(data) ? data : data.items || [];
        this.productCache = items.map((p: any) => ({
          id: p.id,
          sku: p.sku,
          name: p.name,
          category: p.category,
          price: Number(p.price) || 0,
          originalPrice: Number(p.originalPrice) || Number(p.price) || 0,
          unit: p.unit || 'Kg',
          imageUrl: p.imageUrl,
          stock: Number(p.stock) || 0,
        }));
        this.lastCacheTime = now;

        // Đồng bộ toàn bộ 279+ sản phẩm vào PostgreSQL pgvector
        this.vectorStore.syncProductsToVectorDb(this.productCache).catch(err => {
          this.logger.warn(`Lỗi sync sản phẩm vào pgvector: ${err.message}`);
        });
      }
    } catch (e: any) {
      this.logger.warn(`Không gọi được product-service: ${e.message}`);
    }
    return this.productCache;
  }

  private async callGeminiRaw(payload: Record<string, any>): Promise<any> {
    if (!this.apiKey) {
      throw new Error('GEMINI_API_KEY is not configured');
    }

    for (const model of this.models) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${this.apiKey}`;
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(18000),
        });

        if (res.ok) {
          return await res.json();
        }
        const errBody = await res.text().catch(() => '');
        this.logger.warn(`Model ${model} lỗi ${res.status}: ${errBody.slice(0, 180)}`);
      } catch (e: any) {
        this.logger.warn(`Model ${model} exception: ${e.message}`);
      }
    }
    throw new Error('All Gemini models failed');
  }

  /**
   * Vòng lặp Agentic Function Calling (tối đa 3 bước gọi tool)
   */
  private async runAgentLoop(
    systemInstruction: string,
    contents: any[],
    functionDeclarations: any[],
    toolExecutor: (name: string, args: Record<string, any>) => Promise<any>,
    temperature = 0.35,
  ): Promise<{ text: string; usedTools: string[] }> {
    const usedTools: string[] = [];
    const workingContents = [...contents];

    for (let step = 0; step < 3; step++) {
      const payload: Record<string, any> = {
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents: workingContents,
        generationConfig: {
          temperature,
          maxOutputTokens: 1800,
        },
      };
      if (functionDeclarations.length > 0) {
        payload.tools = [{ functionDeclarations }];
      }

      const data = await this.callGeminiRaw(payload);
      const candidate = data?.candidates?.[0];
      const parts = candidate?.content?.parts || [];

      const fnCallParts = parts.filter((p: any) => p.functionCall);
      if (fnCallParts.length > 0) {
        const fnResponses = await Promise.all(
          fnCallParts.map(async (p: any) => {
            const fnName = p.functionCall.name;
            const fnArgs = p.functionCall.args || {};
            usedTools.push(fnName);
            let toolResult: any;
            try {
              toolResult = await toolExecutor(fnName, fnArgs);
            } catch (err: any) {
              toolResult = { error: err.message };
            }
            return {
              functionResponse: {
                name: fnName,
                response: { result: toolResult },
              },
            };
          }),
        );

        workingContents.push({ role: 'model', parts });
        workingContents.push({
          role: 'user',
          parts: fnResponses,
        });
        continue;
      }

      const textPart = parts.map((p: any) => p.text || '').join('').trim();
      if (textPart) {
        return { text: textPart, usedTools };
      }
      break;
    }

    throw new Error('Gemini returned empty response');
  }

  /**
   * ========================================================================
   * 1. TRỢ LÝ AI KHÁCH HÀNG (CUSTOMER WEB) - RAG pgvector + Tool Calling
   * ========================================================================
   */
  async generateAiReply(
    userMessage: string,
    customerInfo: { name?: string; phone?: string; customerId?: string; id?: string } = {},
    recentHistory: Array<{ sender: string; text: string }> = [],
    recentOrders: any[] = [],
  ): Promise<AiReplyResult> {
    const products = await this.getFreshProducts();
    const lower = userMessage.toLowerCase();

    const explicitHandoffWords = [
      'gặp nhân viên',
      'gặp saler',
      'nhân viên tư vấn',
      'người thật',
      'tư vấn viên',
      'khiếu nại',
      'bồi thường',
      'nói chuyện với người',
      'gặp điều phối',
      'điều phối viên',
      'chăm sóc khách hàng',
      'cskh',
    ];
    if (explicitHandoffWords.some(w => lower.includes(w))) {
      return {
        text: 'Dạ, em đã tiếp nhận yêu cầu của Quý khách. Em đang chuyển cuộc trò chuyện đến nhân viên tư vấn của C.T Mart, vui lòng chờ trong giây lát ạ.',
        handoffRequested: true,
        handoffReason: 'Khách hàng chủ động yêu cầu kết nối nhân viên hỗ trợ',
        quickOptions: ['Tra cứu đơn hàng', 'Chính sách giao 2h', 'Chính sách đổi trả 48h'],
      };
    }

    // 1. Truy xuất ngữ nghĩa từ PostgreSQL pgvector
    let vectorContext = '';
    try {
      const searchRes = await this.vectorStore.searchSimilar(userMessage, 6, 0.25, ['CUSTOMER', 'SHARED']);
      vectorContext = this.vectorStore.formatKnowledgeContext(searchRes);
    } catch (err: any) {
      this.logger.warn(`pgvector search error: ${err.message}`);
    }

    const ordersSummary =
      recentOrders && recentOrders.length > 0
        ? recentOrders
            .slice(0, 5)
            .map(o => {
              const itemsStr = (o.items || [])
                .map((it: any) => `${it.productName} (SL: ${it.quantity})`)
                .join(', ');
              return `- Đơn #${o.id.slice(0, 8).toUpperCase()}: ${o.status}, Tổng ${Number(o.totalAmount).toLocaleString('vi-VN')}đ, Món: [${itemsStr}], Giao tới: ${o.customerAddress}`;
            })
            .join('\n')
        : 'Khách hàng chưa có đơn hàng nào gần đây.';

    const systemInstruction = `Bạn là Trợ lý AI thông minh của Siêu thị Thực phẩm Sạch C.T Mart.
Khách hàng hiện tại: ${customerInfo.name || 'Quý khách'}.

QUY TẮC BẮT BUỘC VỀ ĐỊNH DẠNG (TUYỆT ĐỐI KHÔNG VI PHẠM):
- KHÔNG BAO GIỜ dùng ký tự **, *, __, # hoặc dấu nháy ngược để trang trí chữ.
- Chỉ trả lời bằng văn bản thuần sạch sẽ, xuống dòng rõ ràng, dùng gạch đầu dòng (-) hoặc số thứ tự (1., 2.).

NHIỆM VỤ & NĂNG LỰC:
- Bạn có thể trả lời linh hoạt mọi câu hỏi: tìm sản phẩm theo món ăn/ngân sách, gợi ý thực đơn nấu ăn từ nguyên liệu có trong siêu thị, tư vấn cách bảo quản thực phẩm, săn Flash Sale, tra cứu đơn hàng, chính sách giao 2h, đổi trả 48h, thanh toán VNPAY/COD/MoMo, bán sỉ B2B.
- Khi cần tìm sản phẩm cụ thể, lọc theo giá hoặc xem Flash Sale, hãy gọi tool search_products hoặc get_flash_sale_products để lấy giá và tồn kho chính xác.
- Nếu giới thiệu 1 sản phẩm tiêu biểu có trong kho, gắn [TAG_PRODUCT: MÃ_SKU] ở cuối câu để hệ thống hiện thẻ mua nhanh.
- Nếu khách khiếu nại hoặc cần nhân viên xử lý đơn phức tạp, gắn [TAG_HANDOFF: LÝ_DO] ở cuối câu.

TRI THỨC LIÊN QUAN TỪ PGVECTOR RAG:
${vectorContext}

ĐƠN HÀNG GẦN ĐÂY CỦA KHÁCH:
${ordersSummary}`;

    const contents: any[] = [];
    for (const msg of recentHistory.slice(-10)) {
      contents.push({
        role: msg.sender === 'CUSTOMER' ? 'user' : 'model',
        parts: [{ text: msg.text }],
      });
    }
    contents.push({ role: 'user', parts: [{ text: userMessage }] });

    const customerTools = [
      {
        name: 'search_products',
        description: 'Tìm kiếm sản phẩm theo tên, nguyên liệu món ăn hoặc ngân sách trong kho C.T Mart bằng pgvector semantic search.',
        parameters: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Từ khóa món ăn hoặc tên sản phẩm, ví dụ: lẩu thái, thịt bò, rau cải' },
            maxPrice: { type: 'number', description: 'Giá tối đa (VNĐ) nếu khách hỏi theo tầm giá' },
          },
          required: ['query'],
        },
      },
      {
        name: 'get_flash_sale_products',
        description: 'Lấy danh sách các sản phẩm đang có giá giảm Flash Sale hoặc giá tiết kiệm.',
        parameters: { type: 'object', properties: {} },
      },
      {
        name: 'lookup_order_status',
        description: 'Tra cứu chi tiết một đơn hàng cụ thể theo mã đơn hoặc danh sách đơn gần nhất.',
        parameters: {
          type: 'object',
          properties: {
            orderCode: { type: 'string', description: 'Mã đơn hàng nếu khách cung cấp' },
          },
        },
      },
    ];

    try {
      const { text: rawReply } = await this.runAgentLoop(
        systemInstruction,
        contents,
        customerTools,
        async (name, args) => {
          if (name === 'search_products') {
            const q = String(args.query || userMessage);
            const maxPrice = args.maxPrice ? Number(args.maxPrice) : undefined;
            const vecRes = await this.vectorStore.searchSimilar(q, 8, 0.2, ['SHARED']);
            const matchedFromVec = vecRes
              .filter(r => r.doc.category === 'PRODUCT' && r.doc.metadata?.sku)
              .map(r => r.doc.metadata);

            const qTokens = q.toLowerCase().split(/\s+/).filter(w => w.length > 1);
            const keywordMatches = products.filter(p =>
              qTokens.some(tk => p.name.toLowerCase().includes(tk) || (p.category || '').toLowerCase().includes(tk)),
            );

            const combined = [...matchedFromVec, ...keywordMatches];
            const uniq = new Map<string, any>();
            for (const item of combined) {
              if (!item?.sku) continue;
              if (maxPrice && Number(item.price) > maxPrice) continue;
              if (!uniq.has(item.sku)) uniq.set(item.sku, item);
            }
            return { items: Array.from(uniq.values()).slice(0, 8) };
          }
          if (name === 'get_flash_sale_products') {
            const discounted = products
              .filter(p => (p.originalPrice || 0) > p.price && p.stock > 0)
              .slice(0, 8);
            const list = discounted.length > 0 ? discounted : products.filter(p => p.stock > 0).slice(0, 6);
            return { items: list };
          }
          if (name === 'lookup_order_status') {
            const code = String(args.orderCode || '').replace('#', '').toLowerCase();
            if (code) {
              const found = recentOrders.find(
                o => o.id.toLowerCase().startsWith(code) || (o.orderCode || '').toLowerCase().includes(code),
              );
              if (found) return found;
            }
            return { recentOrders: recentOrders.slice(0, 3) };
          }
          return { ok: true };
        },
      );

      let cleanText = rawReply;
      let handoffRequested = false;
      let handoffReason: string | undefined;
      let productCard: ProductCatalogItem | undefined;

      const handoffMatch = cleanText.match(/\[TAG_HANDOFF:\s*(.*?)\]/i);
      if (handoffMatch) {
        handoffRequested = true;
        handoffReason = handoffMatch[1].trim() || 'Cần hỗ trợ chuyên sâu từ nhân viên';
        cleanText = cleanText.replace(/\[TAG_HANDOFF:\s*.*?\]/gi, '');
      }

      const productMatch = cleanText.match(/\[TAG_PRODUCT:\s*([A-Za-z0-9_-]+)\]/i);
      if (productMatch) {
        const targetSku = productMatch[1].trim();
        productCard = products.find(p => p.sku === targetSku || p.sku.includes(targetSku));
        cleanText = cleanText.replace(/\[TAG_PRODUCT:\s*[A-Za-z0-9_-]+\]/gi, '');
      } else {
        productCard = products.find(p => lower.includes(p.name.toLowerCase()));
      }

      cleanText = this.sanitizePlainText(cleanText);

      return {
        text: cleanText,
        handoffRequested,
        handoffReason,
        productCard,
        quickOptions: handoffRequested
          ? ['Gặp nhân viên tư vấn ngay', 'Xem khuyến mãi khác']
          : ['Gợi ý món ăn hôm nay', 'Sản phẩm đang giảm giá', 'Tra cứu đơn hàng'],
      };
    } catch (err: any) {
      this.logger.error(`Customer Gemini reply failed: ${err.message}`);
      return this.fallbackRuleBasedReply(userMessage, products, recentOrders);
    }
  }

  /**
   * ========================================================================
   * 2. TRỢ LÝ AI ĐIỀU PHỐI KHO (WEB DASHBOARD) - pgvector + Live Tools
   * ========================================================================
   */
  async generateOpsReply(
    query: string,
    warehouseCode = 'WH-006',
    recentHistory: Array<{ sender: string; text: string }> = [],
    authHeader?: string,
  ): Promise<OpsReplyResult> {
    if (this.productCache.length === 0) {
      this.getFreshProducts().catch(() => {});
    }

    let vectorContext = '';
    try {
      const searchRes = await this.vectorStore.searchSimilar(query, 5, 0.25, ['OPS', 'SHARED']);
      vectorContext = this.vectorStore.formatKnowledgeContext(searchRes);
    } catch (err: any) {
      this.logger.warn(`OPS pgvector search error: ${err.message}`);
    }

    const systemInstruction = `Bạn là Trợ lý Điều phối & Quản trị Kho thông minh (AI Operations Co-Pilot) của hệ thống SmartWarehouse C.T Mart.
Kho mặc định đang xem: ${warehouseCode}.

QUY TẮC ĐỊNH DẠNG (TUYỆT ĐỐI KHÔNG VI PHẠM):
- KHÔNG BAO GIỜ dùng ký tự **, *, __, # hoặc dấu nháy ngược để trang trí chữ.
- Chỉ dùng văn bản thuần sạch sẽ, rõ ràng, dùng gạch đầu dòng (-) hoặc số thứ tự (1., 2.).

NGUYÊN TẮC TRẢ LỜI THÔNG MINH:
- Khi người dùng hỏi về số liệu thực tế (lô cận hạn, tồn kho sản phẩm, vị trí kệ, tài xế, đơn hàng hôm nay, tiền COD, nhiệt độ độ ẩm IoT, dự báo nhập hàng), BẮT BUỘC gọi các tool tương ứng để lấy dữ liệu thật từ hệ thống, tuyệt đối KHÔNG bịa số liệu.
- Trả lời phân tích sâu, có nhận xét và đề xuất hành động cụ thể cho người quản lý kho.

TRI THỨC VẬN HÀNH TỪ PGVECTOR RAG:
${vectorContext}`;

    const contents: any[] = [];
    for (const msg of recentHistory.slice(-10)) {
      contents.push({
        role: msg.sender === 'USER' ? 'user' : 'model',
        parts: [{ text: msg.text }],
      });
    }
    contents.push({ role: 'user', parts: [{ text: query }] });

    const opsTools = [
      {
        name: 'get_expiring_lots',
        description: 'Lấy danh sách lô hàng sắp hết hạn hoặc cần xử lý tại kho từ inventory-service.',
        parameters: {
          type: 'object',
          properties: {
            warehouseCode: { type: 'string', description: 'Mã kho, mặc định WH-006' },
            withinDays: { type: 'number', description: 'Số ngày tới hạn cần kiểm tra, mặc định 30' },
          },
        },
      },
      {
        name: 'search_inventory_lots',
        description: 'Tìm kiếm tồn kho, mã lô, vị trí kệ (A1..C10) của một sản phẩm hoặc từ khóa.',
        parameters: {
          type: 'object',
          properties: {
            warehouseCode: { type: 'string' },
            keyword: { type: 'string', description: 'Tên sản phẩm, SKU, mã lô hoặc vị trí kệ' },
          },
          required: ['keyword'],
        },
      },
      {
        name: 'get_available_drivers',
        description: 'Lấy danh sách đội tài xế giao hàng thật, biển số xe, loại xe và kiểm tra tài xế nào đang rảnh vs đang đi giao đơn.',
        parameters: {
          type: 'object',
          properties: {
            warehouseCode: { type: 'string', description: 'Mã kho, mặc định WH-006' },
          },
        },
      },
      {
        name: 'get_staff_list',
        description: 'Lấy danh sách nhân viên kho, quản lý kho, nhân viên bán hàng đang làm việc.',
        parameters: {
          type: 'object',
          properties: {
            warehouseCode: { type: 'string', description: 'Mã kho, mặc định WH-006' },
          },
        },
      },
      {
        name: 'get_inbound_outbound_orders',
        description: 'Lấy danh sách phiếu nhập kho hoặc phiếu xuất kho gần nhất và trạng thái xử lý.',
        parameters: {
          type: 'object',
          properties: {
            type: { type: 'string', description: 'INBOUND hoặc OUTBOUND hoặc ALL' },
          },
        },
      },
      {
        name: 'get_orders_and_cod_summary',
        description: 'Thống kê đơn hàng và đối soát tiền thu hộ COD thực tế từ database order-service.',
        parameters: {
          type: 'object',
          properties: {
            warehouseCode: { type: 'string' },
          },
        },
      },
      {
        name: 'get_iot_telemetry',
        description: 'Đọc nhiệt độ, độ ẩm hiện tại của các kệ cảm biến IoT ESP32.',
        parameters: { type: 'object', properties: {} },
      },
      {
        name: 'get_demand_forecast',
        description: 'Lấy dự báo nhu cầu tiêu thụ và gợi ý nhập hàng ROP/EOQ cho một mã SKU.',
        parameters: {
          type: 'object',
          properties: {
            sku: { type: 'string', description: 'Mã SKU sản phẩm' },
          },
          required: ['sku'],
        },
      },
    ];

    try {
      const { text: rawReply, usedTools } = await this.runAgentLoop(
        systemInstruction,
        contents,
        opsTools,
        async (name, args) => {
          const wh = String(args.warehouseCode || warehouseCode || 'WH-006');
          if (name === 'get_expiring_lots' || name === 'search_inventory_lots') {
            const res = await fetch(`http://127.0.0.1:3011/inventory/lots?limit=500&warehouseCode=${encodeURIComponent(wh)}`, {
              signal: AbortSignal.timeout(4000),
            });
            if (!res.ok) return { error: `Inventory API ${res.status}` };
            const lots: any[] = await res.json();
            const products = await this.getFreshProducts();
            const pMap = new Map(products.map(p => [p.id, p]));
            const now = Date.now();

            const activeLots = lots
              .filter(l => (l.remainingQty ?? l.quantity ?? 0) > 0)
              .map(l => {
                const p = pMap.get(l.productId);
                const daysLeft = l.expiryDate
                  ? Math.ceil((new Date(l.expiryDate).getTime() - now) / 86400000)
                  : 999;
                return {
                  lotCode: l.lotCode,
                  sku: p?.sku || l.productId,
                  productName: p?.name || l.productId,
                  location: l.location,
                  zone: l.zone,
                  remainingQty: l.remainingQty ?? l.quantity,
                  daysLeft,
                  expiryDate: l.expiryDate,
                };
              });

            if (name === 'get_expiring_lots') {
              const withinDays = Number(args.withinDays || 30);
              const expiring = activeLots
                .filter(l => l.daysLeft <= withinDays)
                .sort((a, b) => a.daysLeft - b.daysLeft);
              return { totalActiveLots: activeLots.length, expiringCount: expiring.length, lots: expiring.slice(0, 12) };
            }

            const kw = String(args.keyword || '').toLowerCase();
            const matched = activeLots.filter(
              l =>
                l.productName.toLowerCase().includes(kw) ||
                l.sku.toLowerCase().includes(kw) ||
                l.lotCode.toLowerCase().includes(kw) ||
                (l.location || '').toLowerCase().includes(kw),
            );
            return { matchedCount: matched.length, lots: matched.slice(0, 12) };
          }

          if (name === 'get_available_drivers') {
            const headers: Record<string, string> = authHeader ? { Authorization: authHeader } : {};
            const [resDrivers, activeDeliveries] = await Promise.all([
              fetch(`http://127.0.0.1:3012/users/drivers?warehouseCode=${encodeURIComponent(wh)}`, {
                headers,
                signal: AbortSignal.timeout(3500),
              }).catch(() => null),
              this.dataSource
                .query(
                  `SELECT driver_id, driver_name, COUNT(*)::int AS active_orders
                   FROM orders
                   WHERE status IN ('DELIVERING', 'SHIPPED', 'OUT_FOR_DELIVERY')
                     AND (driver_id IS NOT NULL OR driver_name IS NOT NULL)
                   GROUP BY driver_id, driver_name`,
                )
                .catch(() => []),
            ]);

            if (resDrivers && !resDrivers.ok) {
              return { error: `user-service trả về HTTP ${resDrivers.status}` };
            }
            const driversData = resDrivers && resDrivers.ok ? await resDrivers.json() : [];
            const rawDrivers = Array.isArray(driversData) ? driversData : driversData.items || driversData.data || [];
            const busyById = new Map<string, number>();
            const busyByName = new Map<string, number>();
            for (const row of activeDeliveries) {
              if (row.driver_id) busyById.set(String(row.driver_id), Number(row.active_orders));
              if (row.driver_name) busyByName.set(String(row.driver_name).toLowerCase(), Number(row.active_orders));
            }

            const drivers = rawDrivers.map((d: any) => {
              const nameStr = d.fullName || d.name || 'Tài xế';
              const activeOrders = busyById.get(String(d.id)) || busyByName.get(nameStr.toLowerCase()) || 0;
              const isBusy = activeOrders > 0 || String(d.status || '').toUpperCase() === 'BUSY';
              return {
                name: nameStr,
                phone: d.phone,
                warehouseCode: d.warehouseCode || wh,
                vehiclePlate: d.vehiclePlate || 'Chưa cập nhật',
                vehicleType: d.vehicleType || 'Xe tải lạnh/thường',
                availability: isBusy ? `Đang giao (${activeOrders} đơn)` : 'Đang rảnh (Sẵn sàng nhận đơn)',
              };
            });

            const availableCount = drivers.filter((d: any) => d.availability.startsWith('Đang rảnh')).length;
            return { totalDrivers: drivers.length, availableCount, drivers };
          }

          if (name === 'get_staff_list') {
            const headers: Record<string, string> = authHeader ? { Authorization: authHeader } : {};
            const res = await fetch(`http://127.0.0.1:3012/users/staff?warehouseCode=${encodeURIComponent(wh)}`, {
              headers,
              signal: AbortSignal.timeout(3500),
            }).catch(() => null);
            if (!res || !res.ok) return { error: `Không lấy được danh sách nhân viên (HTTP ${res?.status || 0})` };
            const data = await res.json();
            const list = Array.isArray(data) ? data : data.items || data.data || [];
            return {
              totalStaff: list.length,
              staff: list.slice(0, 15).map((s: any) => ({
                name: s.fullName || s.name,
                role: s.role,
                phone: s.phone,
                warehouseCode: s.warehouseCode,
                status: s.status || 'ACTIVE',
              })),
            };
          }

          if (name === 'get_inbound_outbound_orders') {
            const type = String(args.type || 'ALL').toUpperCase();
            const [inRes, outRes] = await Promise.all([
              type !== 'OUTBOUND'
                ? fetch('http://127.0.0.1:3006/inbound-orders?limit=10', { signal: AbortSignal.timeout(3500) }).catch(() => null)
                : null,
              type !== 'INBOUND'
                ? fetch('http://127.0.0.1:3007/outbound-orders?limit=10', { signal: AbortSignal.timeout(3500) }).catch(() => null)
                : null,
            ]);
            const inData = inRes && inRes.ok ? await inRes.json() : [];
            const outData = outRes && outRes.ok ? await outRes.json() : [];
            return {
              inboundOrders: (Array.isArray(inData) ? inData : inData.data || []).slice(0, 8).map((o: any) => ({
                code: o.code || o.orderCode,
                status: o.status,
                warehouseCode: o.warehouseCode,
                createdAt: o.createdAt,
              })),
              outboundOrders: (Array.isArray(outData) ? outData : outData.data || []).slice(0, 8).map((o: any) => ({
                orderCode: o.orderCode,
                status: o.status,
                warehouseCode: o.warehouseCode,
                destination: o.destination,
              })),
            };
          }

          if (name === 'get_orders_and_cod_summary') {
            const statusRows: any[] = await this.dataSource.query(
              `SELECT status, COUNT(*)::int AS cnt, COALESCE(SUM(total_amount),0)::numeric AS total_amt
               FROM orders
               GROUP BY status`,
            );
            const codRows: any[] = await this.dataSource.query(
              `SELECT COUNT(*)::int AS cod_orders, COALESCE(SUM(total_amount),0)::numeric AS cod_total
               FROM orders
               WHERE payment_method = 'COD' AND status != 'CANCELLED'`,
            );
            return {
              byStatus: statusRows,
              codSummary: codRows[0] || { cod_orders: 0, cod_total: 0 },
            };
          }

          if (name === 'get_iot_telemetry') {
            const [climateRes, shelfRes] = await Promise.all([
              fetch('http://127.0.0.1:3002/climate/status', { signal: AbortSignal.timeout(3500) }).catch(() => null),
              fetch('http://127.0.0.1:3002/shelf/status', { signal: AbortSignal.timeout(3500) }).catch(() => null),
            ]);
            const climate = climateRes && climateRes.ok ? await climateRes.json() : null;
            const shelves = shelfRes && shelfRes.ok ? await shelfRes.json() : null;
            if (climate || shelves) return { climate, shelves };
            return { note: 'Không lấy được dữ liệu cảm biến trực tiếp từ iot-service.' };
          }

          if (name === 'get_demand_forecast') {
            const sku = encodeURIComponent(String(args.sku || ''));
            const res = await fetch(`http://127.0.0.1:3003/ai/forecast/${sku}`, { signal: AbortSignal.timeout(4000) }).catch(() => null);
            if (res && res.ok) return await res.json();
            return { note: `Không có dữ liệu dự báo cho SKU ${args.sku}` };
          }

          return { ok: true };
        },
        0.3,
      );

      const suggestedRoutes: OpsActionRoute[] = [];
      if (usedTools.includes('get_expiring_lots') || usedTools.includes('search_inventory_lots')) {
        suggestedRoutes.push({ label: 'Kiểm tra Tồn kho', path: '/inventory', color: '#0f766e' });
        suggestedRoutes.push({ label: 'Mở Sơ đồ Kho 3D', path: '/warehouse-3d', color: '#0284c7' });
      }
      if (usedTools.includes('get_available_drivers')) {
        suggestedRoutes.push({ label: 'Điều phối VRP', path: '/transport-optimization', color: '#0284c7' });
      }
      if (usedTools.includes('get_orders_and_cod_summary')) {
        suggestedRoutes.push({ label: 'Sổ Quỹ & Báo cáo', path: '/reports', color: '#d97706' });
      }
      if (usedTools.includes('get_iot_telemetry')) {
        suggestedRoutes.push({ label: 'Giám sát IoT', path: '/iot-monitoring', color: '#0f766e' });
      }

      return {
        text: this.sanitizePlainText(rawReply),
        suggestedRoutes,
        usedTools,
      };
    } catch (err: any) {
      this.logger.error(`OPS Gemini reply failed: ${err.message}`);
      return {
        text: this.sanitizePlainText(
          `Hiện tại trợ lý AI đang tạm gián đoạn kết nối tới mô hình Gemini (${err.message}). Bạn có thể truy cập trực tiếp mục Tồn kho, Điều phối VRP hoặc Báo cáo để xem số liệu thời gian thực.`,
        ),
        suggestedRoutes: [
          { label: 'Quản lý Tồn kho', path: '/inventory', color: '#0f766e' },
          { label: 'Báo cáo & COD', path: '/reports', color: '#d97706' },
        ],
        usedTools: [],
      };
    }
  }

  async generateAiSummary(messages: Array<{ sender: string; text: string }>): Promise<string> {
    if (messages.length === 0) return 'Khách hàng mới bắt đầu cuộc trò chuyện.';
    try {
      const dialog = messages.map(m => `${m.sender}: ${m.text}`).join('\n');
      const data = await this.callGeminiRaw({
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `Tóm tắt ngắn gọn trong 1 đến 2 câu nhu cầu cốt lõi của khách hàng sau (tuyệt đối không dùng dấu **):\n\n${dialog}`,
              },
            ],
          },
        ],
      });
      const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      return this.sanitizePlainText(raw).slice(0, 220);
    } catch {
      return 'Khách hàng đang cần tư vấn về sản phẩm và chính sách bán hàng của siêu thị.';
    }
  }

  private fallbackRuleBasedReply(userMessage: string, products: ProductCatalogItem[], recentOrders: any[] = []): AiReplyResult {
    const lower = userMessage.toLowerCase().trim();
    let text = '';
    let productCard: ProductCatalogItem | undefined;
    let quickOptions: string[] = ['Tra cứu đơn hàng', 'Sản phẩm khuyến mãi', 'Gặp điều phối viên'];

    if (lower.includes('đơn hàng') || lower.includes('kiểm tra đơn')) {
      if (recentOrders.length > 0) {
        const o = recentOrders[0];
        text = `Dạ, đơn hàng gần nhất #${o.id.slice(0, 8).toUpperCase()} đang ở trạng thái ${o.status}, tổng tiền ${Number(o.totalAmount).toLocaleString('vi-VN')}đ.`;
      } else {
        text = 'Dạ, Quý khách vui lòng cung cấp mã đơn hàng để em kiểm tra ngay ạ.';
      }
    } else if (lower.includes('đổi trả')) {
      text = 'Dạ, C.T Mart áp dụng chính sách đổi trả 1-đổi-1 hoặc hoàn tiền 100% trong vòng 48 giờ nếu thực phẩm có lỗi hư hỏng hoặc giao sai món.';
    } else if (lower.includes('giao') || lower.includes('ship')) {
      text = 'Dạ, C.T Mart giao hỏa tốc trong 2 giờ tại nội thành TP.HCM, miễn phí vận chuyển cho đơn từ 300.000đ trở lên.';
    } else {
      const matched = products.find(p => lower.includes(p.name.toLowerCase()));
      if (matched) {
        text = `Dạ, C.T Mart hiện có ${matched.name} giá ${matched.price.toLocaleString('vi-VN')}đ/${matched.unit}, còn ${matched.stock} ${matched.unit} trong kho.`;
        productCard = matched;
      } else {
        text = 'Dạ, C.T Mart xin chào Quý khách. Em có thể hỗ trợ tìm sản phẩm, gợi ý món ăn, kiểm tra đơn hàng và tư vấn chính sách giao hàng 2h ạ.';
      }
    }

    return {
      text: this.sanitizePlainText(text),
      handoffRequested: false,
      productCard,
      quickOptions,
    };
  }
}
