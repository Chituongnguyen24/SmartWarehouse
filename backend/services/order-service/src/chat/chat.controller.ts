import { Controller, Get, Post, Patch, Delete, Body, Param, Query, Res, Headers } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { Response } from 'express';
import { ChatService } from './chat.service';
import { GeminiChatService } from './gemini-chat.service';

@ApiTags('Chat Support & AI Co-Pilot')
@Controller('chat')
export class ChatController {
  constructor(
    private readonly chatService: ChatService,
    private readonly geminiChatService: GeminiChatService,
  ) {}

  @Post('ops/ask')
  @ApiOperation({ summary: 'Hỏi đáp AI Co-Pilot điều phối kho (pgvector RAG + Live Tools)' })
  async askOpsCopilot(
    @Body() body: { query: string; warehouseCode?: string; history?: Array<{ sender: string; text: string }> },
    @Headers('authorization') authHeader?: string,
  ) {
    return this.geminiChatService.generateOpsReply(
      body.query || '',
      body.warehouseCode || 'WH-006',
      body.history || [],
      authHeader,
    );
  }

  @Post('sessions/init')
  @ApiOperation({ summary: 'Khởi tạo hoặc khôi phục phiên chat khách hàng' })
  async initSession(
    @Body() body: { customerPhone?: string; customerName?: string; customerId?: string; sessionId?: string },
  ) {
    return this.chatService.initOrGetSession(body.customerPhone, body.customerName, body.customerId, body.sessionId);
  }

  @Get('sessions')
  @ApiOperation({ summary: 'Lấy danh sách các phiên chat cho nhân viên bán hàng' })
  async getSessions(@Query('status') status?: string) {
    return this.chatService.getAllSessions(status);
  }

  @Post('upload')
  @ApiOperation({ summary: 'Upload hình ảnh hoặc video tin nhắn chat lên Amazon S3' })
  async uploadMedia(
    @Body() body: { mediaBase64: string; filename?: string; mimeType?: string },
  ) {
    return this.chatService.uploadMedia(body.mediaBase64, body.filename, body.mimeType);
  }

  @Get('media/:folder/:subfolder/:filename')
  @ApiOperation({ summary: 'Xem hoặc tải hình ảnh / video tin nhắn chat theo thư mục' })
  async getChatMedia(
    @Param('folder') folder: string,
    @Param('subfolder') subfolder: string,
    @Param('filename') filename: string,
    @Res() res: Response,
  ) {
    const key = `${folder}/${subfolder}/${filename}`;
    return this.chatService.streamChatMedia(key, res);
  }

  @Get('media/:filename')
  @ApiOperation({ summary: 'Xem hoặc tải hình ảnh / video tin nhắn chat' })
  async getChatMediaSingle(
    @Param('filename') filename: string,
    @Res() res: Response,
  ) {
    return this.chatService.streamChatMedia(filename, res);
  }

  @Get('sessions/:id/messages')
  @ApiOperation({ summary: 'Lấy toàn bộ lịch sử tin nhắn của một phiên chat' })
  async getMessages(@Param('id') sessionId: string) {
    return this.chatService.getSessionMessages(sessionId);
  }

  @Post('sessions/:id/messages')
  @ApiOperation({ summary: 'Gửi tin nhắn trong phiên chat' })
  async sendMessage(
    @Param('id') sessionId: string,
    @Body() body: { sender: 'CUSTOMER' | 'STAFF'; text: string; staffId?: string; staffName?: string; customerName?: string; imageUrl?: string },
  ) {
    if (body.sender === 'STAFF') {
      return this.chatService.saveStaffReply(sessionId, body.staffId || 'staff-1', body.staffName || 'Tư vấn viên', body.text, body.imageUrl);
    } else {
      const saved = await this.chatService.saveCustomerMessage(sessionId, body.text, body.customerName, body.imageUrl);
      const session = await this.chatService.initOrGetSession(undefined, undefined, undefined, sessionId);
      
      // Nếu khách đã yêu cầu gặp Saler hoặc Saler đang trực tiếp tư vấn -> Tuyệt đối không để AI xen vào
      if (session.status === 'STAFF_CONNECTED' || session.status === 'WAITING_FOR_STAFF') {
        return { customerMessage: saved, session, aiReply: null };
      }

      const aiReply = await this.chatService.processAiReply(sessionId, body.text || (body.imageUrl ? '[Gửi hình ảnh]' : ''));
      return { customerMessage: saved, aiReply: aiReply.message, session: aiReply.session };
    }
  }

  @Post('sessions/:id/takeover')
  @ApiOperation({ summary: 'Nhân viên bán hàng tiếp nhận phiên chat' })
  async takeover(
    @Param('id') sessionId: string,
    @Body() body: { staffId: string; staffName: string },
  ) {
    return this.chatService.staffTakeover(sessionId, body.staffId, body.staffName);
  }

  @Post('sessions/:id/request-handoff')
  @ApiOperation({ summary: 'Khách hàng yêu cầu gặp nhân viên tư vấn' })
  async requestHandoff(
    @Param('id') sessionId: string,
    @Body() body: { reason?: string },
  ) {
    return this.chatService.requestHandoff(sessionId, body.reason);
  }

  @Post('sessions/:id/handback')
  @ApiOperation({ summary: 'Chuyển lại quyền hỗ trợ cho Trợ lý AI' })
  async handback(@Param('id') sessionId: string) {
    return this.chatService.handBackToAi(sessionId);
  }

  @Patch('sessions/mark-all-read')
  @ApiOperation({ summary: 'Đánh dấu tất cả phiên chat là đã đọc' })
  async markAllRead() {
    return this.chatService.markAllSessionsAsRead();
  }

  @Patch('sessions/:id/mark-read')
  @ApiOperation({ summary: 'Đánh dấu phiên chat đã được nhân viên đọc/xem' })
  async markSessionRead(@Param('id') sessionId: string) {
    return this.chatService.markSessionAsRead(sessionId);
  }

  @Delete('sessions/:id')
  @ApiOperation({ summary: 'Xóa vĩnh viễn phiên chat và giải phóng bộ nhớ' })
  async deleteSession(@Param('id') sessionId: string) {
    await this.chatService.deleteSession(sessionId);
    return { success: true, message: `Phiên chat ${sessionId} đã được xóa thành công` };
  }
}

