import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import * as crypto from 'crypto';

export type VectorDomain = 'CUSTOMER' | 'OPS' | 'SHARED';

export interface VectorDocument {
  id: string;
  domain: VectorDomain;
  category: 'POLICY' | 'LOGISTICS' | 'STORAGE' | 'PROMOTION' | 'B2B' | 'PRODUCT' | 'FAQ' | 'OPS_GUIDE' | 'CULINARY';
  title: string;
  content: string;
  metadata?: Record<string, any>;
}

export interface SearchResult {
  doc: VectorDocument;
  score: number;
}

@Injectable()
export class VectorStoreService implements OnModuleInit {
  private readonly logger = new Logger(VectorStoreService.name);
  private readonly apiKey: string;
  private readonly embeddingModel = 'gemini-embedding-001';
  private readonly embeddingDim = 768;
  private pgVectorReady = false;

  // Cache embedding trong RAM cho truy vấn lặp lại (LRU đơn giản tối đa 500 câu)
  private embeddingCache: Map<string, number[]> = new Map();

  constructor(
    private readonly config: ConfigService,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {
    this.apiKey =
      this.config.get<string>('GEMINI_API_KEY') ||
      process.env.GEMINI_API_KEY ||
      '';
  }

  async onModuleInit() {
    try {
      await this.ensurePgVectorSchema();
      this.pgVectorReady = true;
      this.logger.log('PostgreSQL pgvector (ai_knowledge_vectors, 768d HNSW) đã sẵn sàng.');

      // Seed tri thức nền ở chế độ nền để không chặn startup
      setTimeout(() => {
        this.seedAndIndexDefaultKnowledge().catch(err => {
          this.logger.warn(`Lỗi khi seed/index tri thức nền pgvector: ${err.message}`);
        });
      }, 2500);
    } catch (err: any) {
      this.logger.error(`Không thể khởi tạo pgvector schema: ${err.message}`);
    }
  }

  private async ensurePgVectorSchema() {
    await this.dataSource.query(`CREATE EXTENSION IF NOT EXISTS vector;`);
    await this.dataSource.query(`
      CREATE TABLE IF NOT EXISTS ai_knowledge_vectors (
        id VARCHAR(160) PRIMARY KEY,
        domain VARCHAR(24) NOT NULL DEFAULT 'SHARED',
        category VARCHAR(48) NOT NULL,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
        content_hash VARCHAR(64) NOT NULL,
        embedding vector(768),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    await this.dataSource.query(`CREATE INDEX IF NOT EXISTS idx_ai_vectors_domain ON ai_knowledge_vectors(domain);`);
    await this.dataSource.query(`CREATE INDEX IF NOT EXISTS idx_ai_vectors_hnsw ON ai_knowledge_vectors USING hnsw (embedding vector_cosine_ops);`);
  }

  private hashContent(title: string, content: string, domain: string): string {
    return crypto.createHash('sha256').update(`${domain}|${title}|${content}`).digest('hex');
  }

  private toPgVectorLiteral(vec: number[]): string {
    return `[${vec.join(',')}]`;
  }

  /**
   * Gọi Gemini Embedding API (`gemini-embedding-001`, 768 chiều)
   */
  async getEmbedding(text: string): Promise<number[] | null> {
    const cleanText = text.replace(/\s+/g, ' ').trim();
    if (!cleanText || !this.apiKey) return null;

    if (this.embeddingCache.has(cleanText)) {
      return this.embeddingCache.get(cleanText)!;
    }

    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.embeddingModel}:embedContent?key=${this.apiKey}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: `models/${this.embeddingModel}`,
          content: { parts: [{ text: cleanText.slice(0, 1500) }] },
          outputDimensionality: this.embeddingDim,
        }),
        signal: AbortSignal.timeout(8000),
      });

      if (res.ok) {
        const data = await res.json();
        const vector: number[] = data.embedding?.values || [];
        if (vector.length === this.embeddingDim) {
          if (this.embeddingCache.size >= 500) {
            const firstKey = this.embeddingCache.keys().next().value;
            if (firstKey) this.embeddingCache.delete(firstKey);
          }
          this.embeddingCache.set(cleanText, vector);
          return vector;
        }
      } else {
        const errText = await res.text().catch(() => '');
        this.logger.warn(`Embedding API ${res.status}: ${errText.slice(0, 160)}`);
      }
    } catch (err: any) {
      this.logger.warn(`Embedding API error: ${err.message}`);
    }
    return null;
  }

  /**
   * Batch embed nhiều văn bản cùng lúc để giảm số lần gọi HTTP
   */
  private async batchEmbedTexts(texts: string[]): Promise<(number[] | null)[]> {
    if (!this.apiKey || texts.length === 0) return texts.map(() => null);
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.embeddingModel}:batchEmbedContents?key=${this.apiKey}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requests: texts.map(t => ({
            model: `models/${this.embeddingModel}`,
            content: { parts: [{ text: t.replace(/\s+/g, ' ').trim().slice(0, 1500) }] },
            outputDimensionality: this.embeddingDim,
          })),
        }),
        signal: AbortSignal.timeout(20000),
      });
      if (res.ok) {
        const data = await res.json();
        const embeddings = data.embeddings || [];
        return texts.map((_, idx) => {
          const vals = embeddings[idx]?.values;
          return Array.isArray(vals) && vals.length === this.embeddingDim ? vals : null;
        });
      }
    } catch (err: any) {
      this.logger.warn(`Batch embedding failed, fallback single: ${err.message}`);
    }
    // Fallback tuần tự nếu batch lỗi
    const results: (number[] | null)[] = [];
    for (const t of texts) {
      results.push(await this.getEmbedding(t));
      await new Promise(r => setTimeout(r, 80));
    }
    return results;
  }

  /**
   * Upsert nhiều tài liệu vào pgvector, chỉ gọi embedding cho tài liệu mới hoặc thay đổi nội dung
   */
  async upsertDocuments(docs: VectorDocument[]): Promise<number> {
    if (!this.pgVectorReady || docs.length === 0) return 0;

    // Lấy hash hiện có trong Postgres để bỏ qua các dòng không đổi
    const existingRows: Array<{ id: string; content_hash: string; has_emb: boolean }> =
      await this.dataSource.query(
        `SELECT id, content_hash, (embedding IS NOT NULL) AS has_emb FROM ai_knowledge_vectors`,
      );
    const existingMap = new Map(existingRows.map(r => [r.id, r]));

    const toProcess: Array<{ doc: VectorDocument; hash: string }> = [];
    for (const doc of docs) {
      const hash = this.hashContent(doc.title, doc.content, doc.domain);
      const cur = existingMap.get(doc.id);
      if (!cur || cur.content_hash !== hash || !cur.has_emb) {
        toProcess.push({ doc, hash });
      }
    }

    if (toProcess.length === 0) return 0;

    const BATCH_SIZE = 25;
    let indexedCount = 0;

    for (let i = 0; i < toProcess.length; i += BATCH_SIZE) {
      const slice = toProcess.slice(i, i + BATCH_SIZE);
      const texts = slice.map(item => `${item.doc.title}. ${item.doc.content}`);
      const vectors = await this.batchEmbedTexts(texts);

      for (let j = 0; j < slice.length; j++) {
        const { doc, hash } = slice[j];
        const vec = vectors[j];
        const vecLiteral = vec ? this.toPgVectorLiteral(vec) : null;

        await this.dataSource.query(
          `INSERT INTO ai_knowledge_vectors (id, domain, category, title, content, metadata, content_hash, embedding, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8::vector, NOW())
           ON CONFLICT (id) DO UPDATE SET
             domain = EXCLUDED.domain,
             category = EXCLUDED.category,
             title = EXCLUDED.title,
             content = EXCLUDED.content,
             metadata = EXCLUDED.metadata,
             content_hash = EXCLUDED.content_hash,
             embedding = COALESCE(EXCLUDED.embedding, ai_knowledge_vectors.embedding),
             updated_at = NOW()`,
          [
            doc.id,
            doc.domain,
            doc.category,
            doc.title,
            doc.content,
            JSON.stringify(doc.metadata || {}),
            hash,
            vecLiteral,
          ],
        );
        if (vec) indexedCount++;
      }

      if (i + BATCH_SIZE < toProcess.length) {
        await new Promise(r => setTimeout(r, 150));
      }
    }

    if (indexedCount > 0) {
      this.logger.log(`Đã đồng bộ ${indexedCount}/${toProcess.length} vector vào PostgreSQL pgvector.`);
    }
    return indexedCount;
  }

  /**
   * Đồng bộ toàn bộ sản phẩm từ product-service vào pgvector (không giới hạn 40 SP)
   */
  async syncProductsToVectorDb(products: any[]) {
    if (!this.pgVectorReady || !products || products.length === 0) return;
    const docs: VectorDocument[] = products.map(p => {
      const docId = `prod-${p.id || p.sku}`;
      const priceStr = Number(p.price || 0).toLocaleString('vi-VN');
      const origStr = Number(p.originalPrice || p.price || 0).toLocaleString('vi-VN');
      const promoNote =
        Number(p.originalPrice || 0) > Number(p.price || 0)
          ? `Đang giảm giá từ ${origStr}đ xuống còn ${priceStr}đ.`
          : `Giá bán ${priceStr}đ.`;

      return {
        id: docId,
        domain: 'SHARED',
        category: 'PRODUCT',
        title: `${p.name} (${p.category || 'Thực phẩm'})`,
        content: `Mã SKU: ${p.sku}. Đơn vị: ${p.unit || 'Sản phẩm'}. ${promoNote} Tồn kho hiện tại: ${p.stock ?? 0}. Khu bảo quản: ${p.storageType || p.storageZone || 'Tiêu chuẩn'}. Phù hợp chế biến bữa ăn gia đình, đảm bảo nguồn gốc sạch tại C.T Mart.`,
        metadata: {
          id: p.id,
          sku: p.sku,
          name: p.name,
          category: p.category,
          price: Number(p.price) || 0,
          originalPrice: Number(p.originalPrice) || Number(p.price) || 0,
          unit: p.unit || 'SP',
          imageUrl: p.imageUrl,
          stock: Number(p.stock) || 0,
        },
      };
    });

    await this.upsertDocuments(docs);
  }

  /**
   * Seed tri thức chuyên sâu cho cả Khách hàng (CUSTOMER) và Vận hành kho (OPS)
   */
  private async seedAndIndexDefaultKnowledge() {
    const knowledgeDocs: VectorDocument[] = [
      // === CUSTOMER & SHARED ===
      {
        id: 'kb-shipping-policy',
        domain: 'CUSTOMER',
        category: 'LOGISTICS',
        title: 'Chính sách vận chuyển và Giao hàng hỏa tốc 2 giờ',
        content:
          'Siêu thị C.T Mart áp dụng giao hàng hỏa tốc trong 2 giờ cho các quận nội thành TP.HCM (Quận 1, 3, 5, 7, 10, Gò Vấp, Bình Thạnh, Tân Bình, Phú Nhuận, TP. Thủ Đức). Đơn từ 300.000đ được miễn phí vận chuyển 100%, đơn dưới 300.000đ phí đồng giá 20.000đ. Xe giao hàng có thùng giữ nhiệt lạnh bảo đảm độ tươi.',
      },
      {
        id: 'kb-return-policy',
        domain: 'CUSTOMER',
        category: 'POLICY',
        title: 'Chính sách bảo hành và Đổi trả 1-đổi-1 trong 48 giờ',
        content:
          'Khách hàng được quyền đồng kiểm hàng trước khi thanh toán. Nếu thực phẩm có lỗi dập nát, ôi hỏng, héo úa hoặc giao sai món, C.T Mart hỗ trợ đổi mới 1-đổi-1 hoặc hoàn tiền 100% trong vòng 48 giờ kể từ khi nhận hàng.',
      },
      {
        id: 'kb-cold-chain-storage',
        domain: 'SHARED',
        category: 'STORAGE',
        title: 'Quy chuẩn bảo quản lạnh và Kiểm soát nhiệt độ IoT (Cold Chain)',
        content:
          'Hệ thống kho SmartWarehouse duy trì 3 dải nhiệt độ chuẩn HACCP/VietGAP: Kho mát (COOL, kệ A1-A8) từ 2°C đến 8°C cho rau củ, trái cây, sữa tươi, thịt mát; Kho đông (FROZEN, kệ B1-B8) từ -18°C đến -22°C cho hải sản và thực phẩm cấp đông; Kho khô (DRY, kệ C1-C10) từ 20°C đến 25°C, độ ẩm dưới 60%. Cảm biến SHT30 đo mỗi 2 giây và lọc trượt 30 giây.',
      },
      {
        id: 'kb-fefo-clearance',
        domain: 'SHARED',
        category: 'PROMOTION',
        title: 'Quy tắc xuất kho Adaptive FEFO và Flash Sale hàng cận hạn',
        content:
          'Hệ thống ưu tiên xuất lô cận hạn trước theo thuật toán Adaptive FEFO kết hợp động học Arrhenius (Q10) và AHP. Hàng còn 2-3 ngày sử dụng được đưa vào chương trình Flash Sale giảm 20% đến 50% mỗi ngày giúp khách mua thực phẩm sạch giá tốt và chống lãng phí.',
      },
      {
        id: 'kb-promotions-vouchers',
        domain: 'CUSTOMER',
        category: 'PROMOTION',
        title: 'Chương trình ưu đãi và Mã giảm giá',
        content:
          'Các mã ưu đãi đang áp dụng tại C.T Mart: FREESHIP300 (miễn phí giao hàng cho đơn từ 300.000đ), FRESH10 (giảm 10% tối đa 30.000đ cho rau củ VietGAP), HEALTHY50 (giảm 50.000đ cho đơn từ 500.000đ). Nhập mã trực tiếp tại bước thanh toán.',
      },
      {
        id: 'kb-payment-methods',
        domain: 'CUSTOMER',
        category: 'FAQ',
        title: 'Phương thức thanh toán và Giờ hoạt động',
        content:
          'C.T Mart hỗ trợ thanh toán COD (tiền mặt khi nhận hàng), VNPAY-QR, ví MoMo và thẻ quốc tế. Cổng đặt hàng mở 24/7, khung giờ giao hàng từ 07:00 sáng đến 21:30 tối hàng ngày kể cả thứ 7 và Chủ nhật.',
      },
      {
        id: 'kb-b2b-wholesale',
        domain: 'CUSTOMER',
        category: 'B2B',
        title: 'Chính sách bán sỉ B2B cho nhà hàng, bếp ăn',
        content:
          'C.T Mart cung cấp sỉ cho nhà hàng, trường học, bếp ăn với chiết khấu 15% đến 25% theo sản lượng, giao sáng sớm 05:00-06:30, đầy đủ chứng từ VietGAP và hóa đơn VAT điện tử.',
      },
      {
        id: 'kb-culinary-tips',
        domain: 'CUSTOMER',
        category: 'CULINARY',
        title: 'Gợi ý thực đơn gia đình, nấu lẩu, món mặn và bảo quản thực phẩm tại nhà',
        content:
          'Gợi ý nấu ăn nhanh: Lẩu Thái hoặc lẩu hải sản cần tôm, cá viên, mực, nấm, rau cải ngọt/cải bó xôi, bún/mì. Bữa cơm gia đình: thịt gà/đùi gà chiên hoặc kho, cá nục/cá ngân kho cà, canh bầu hoặc rau cải xào tỏi, tráng miệng chuối/bưởi. Mẹo bảo quản: thịt cá tươi để ngăn mát 0-4°C dùng trong 2 ngày hoặc cấp đông -18°C; rau lá bọc giấy thấm ẩm để ngăn rau.',
      },
      // === OPS (WEB DASHBOARD) ===
      {
        id: 'kb-ops-inbound-putaway',
        domain: 'OPS',
        category: 'OPS_GUIDE',
        title: 'Quy trình Nhập kho QC và Gợi ý vị trí kệ (Putaway)',
        content:
          'Khi nhập kho: tạo phiếu nhập hoặc chọn từ đề xuất ROP, kiểm định chất lượng QC (chụp ảnh chứng từ, kiểm tra nhiệt độ và hạn dùng tối thiểu RSL >= 70%), hệ thống tự động sinh mã lô LOT-CP-... và gợi ý vị trí kệ trống phù hợp theo vùng nhiệt độ COOL (A1-A8), FROZEN (B1-B8), DRY (C1-C10).',
      },
      {
        id: 'kb-ops-wave-pick-to-light',
        domain: 'OPS',
        category: 'OPS_GUIDE',
        title: 'Quy trình Soạn hàng Wave 3D và Đèn Pick-to-Light A1-A3',
        content:
          'Nhân viên kho dùng Staff App để gom đơn Wave, xem định vị kệ 3D và kích hoạt đèn LED/còi Pick-to-Light trên 3 giàn kệ Kho Mát A1, A2, A3 (ESP32). Khi quét Barcode (SKU) trên kệ sẽ tăng +1 sản phẩm; khi quét QR (mã lô) sẽ xác nhận lấy trọn lô. Nút STOP vật lý trên kệ dùng để tắt đèn/còi xác nhận hoàn tất lấy hàng.',
      },
      {
        id: 'kb-ops-vrp-dispatch',
        domain: 'OPS',
        category: 'OPS_GUIDE',
        title: 'Thuật toán Điều phối đa kho và Định tuyến VRP 8 trục',
        content:
          'Hệ thống chọn kho gần nhất có đủ tồn khả dụng ATP theo khoảng cách Haversine (ví dụ kho Gò Vấp WH-006). Khi chia tuyến giao hàng, thuật toán gom cụm theo góc phương vị Bearing (8 trục) và tối ưu lộ trình bằng Clarke-Wright Savings, bắt buộc tách riêng tuyến xe lạnh (hàng COOL/FROZEN) và xe thường (hàng DRY).',
      },
      {
        id: 'kb-ops-cod-settlement',
        domain: 'OPS',
        category: 'OPS_GUIDE',
        title: 'Quy trình Xác nhận e-POD và Đối soát thu hộ COD',
        content:
          'Tài xế sử dụng Driver App đi theo tuyến VRP, theo dõi nhiệt độ thùng lạnh, chụp ảnh bàn giao e-POD khi giao xong. Với đơn COD, số tiền thu hộ được ghi nhận vào sổ đối soát của tài xế để kế toán/quản lý kiểm tra và xác nhận nộp quỹ cuối ca tại trang Báo cáo & Đối soát COD.',
      },
    ];

    await this.upsertDocuments(knowledgeDocs);
  }

  /**
   * Tìm kiếm ngữ nghĩa bằng PostgreSQL pgvector (cosine similarity) + keyword boost
   */
  async searchSimilar(
    queryText: string,
    topK = 5,
    threshold = 0.28,
    domains: VectorDomain[] = ['CUSTOMER', 'SHARED'],
  ): Promise<SearchResult[]> {
    if (!this.pgVectorReady || !queryText || queryText.trim().length === 0) return [];

    const queryVector = await this.getEmbedding(queryText);
    const domainList = domains.length > 0 ? domains : ['CUSTOMER', 'SHARED'];

    // Nếu có embedding từ Gemini -> dùng pgvector HNSW cosine similarity
    if (queryVector && queryVector.length === this.embeddingDim) {
      const vecLit = this.toPgVectorLiteral(queryVector);
      const rows: any[] = await this.dataSource.query(
        `SELECT id, domain, category, title, content, metadata,
                1 - (embedding <=> $1::vector) AS cosine_score
         FROM ai_knowledge_vectors
         WHERE embedding IS NOT NULL AND domain = ANY($2::text[])
         ORDER BY embedding <=> $1::vector ASC
         LIMIT $3`,
        [vecLit, domainList, Math.max(topK * 3, 15)],
      );

      const lowerTokens = queryText
        .toLowerCase()
        .split(/\s+/)
        .filter(w => w.length > 1);

      const scored: SearchResult[] = rows
        .map(row => {
          let score = Number(row.cosine_score) || 0;
          const docText = `${row.title} ${row.content}`.toLowerCase();
          let hits = 0;
          for (const tk of lowerTokens) {
            if (docText.includes(tk)) hits++;
          }
          if (hits > 0 && lowerTokens.length > 0) {
            score += Math.min(0.18, (hits / lowerTokens.length) * 0.18);
          }
          return {
            doc: {
              id: row.id,
              domain: row.domain,
              category: row.category,
              title: row.title,
              content: row.content,
              metadata: row.metadata || {},
            } as VectorDocument,
            score,
          };
        })
        .filter(r => r.score >= threshold)
        .sort((a, b) => b.score - a.score)
        .slice(0, topK);

      if (scored.length > 0) return scored;
    }

    // Fallback keyword SQL ILIKE nếu embedding API tạm lỗi
    const cleanQ = `%${queryText.trim().split(/\s+/).slice(0, 3).join('%')}%`;
    const fallbackRows: any[] = await this.dataSource.query(
      `SELECT id, domain, category, title, content, metadata
       FROM ai_knowledge_vectors
       WHERE domain = ANY($1::text[])
         AND (title ILIKE $2 OR content ILIKE $2)
       LIMIT $3`,
      [domainList, cleanQ, topK],
    );

    return fallbackRows.map(row => ({
      doc: {
        id: row.id,
        domain: row.domain,
        category: row.category,
        title: row.title,
        content: row.content,
        metadata: row.metadata || {},
      },
      score: 0.5,
    }));
  }

  formatKnowledgeContext(results: SearchResult[]): string {
    if (!results || results.length === 0) {
      return 'Không có tài liệu liên quan trực tiếp trong Vector DB.';
    }
    return results
      .map(
        (r, idx) =>
          `[Nguồn ${idx + 1} - ${r.doc.title} (${(r.score * 100).toFixed(0)}%)]\n${r.doc.content}`,
      )
      .join('\n\n');
  }
}
