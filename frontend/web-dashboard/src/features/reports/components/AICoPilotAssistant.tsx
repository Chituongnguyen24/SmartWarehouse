import React, { useState, useRef, useEffect } from 'react';
import {
  Send,
  X,
  Bot,
  User,
  Truck,
  Boxes,
  Receipt,
  Printer,
  ShieldAlert,
  ChevronRight,
  RefreshCw,
  Activity,
  Layers,
  MapPin,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/features/auth';
import { useWarehouse } from '@/shared';
import { getApiHost } from '@/shared/utils/apiConfig';

const sanitizePlainText = (text: string): string => {
  if (!text) return '';
  return text
    .replace(/\*\*(.*?)\*\*/gs, '$1')
    .replace(/__(.*?)__/gs, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^\s*#{1,6}\s+/gm, '')
    .replace(/\*\*/g, '')
    .trim();
};

interface Message {
  id: string;
  sender: 'AI' | 'USER';
  text: string;
  timestamp: string;
  actionButtons?: { label: string; action: () => void; color?: string }[];
}

const QUICK_PROMPTS = [
  'Kiểm tra lô hàng cận hạn cần xử lý',
  'Tìm tài xế khả dụng hiện tại',
  'Tổng hợp đơn hàng và đối soát COD',
  'Kiểm tra nhiệt độ độ ẩm IoT các kệ',
  'Tìm vị trí kệ của thịt gà hoặc cá',
  'Quy trình soạn hàng Pick-to-Light A1-A3',
];

export const AICoPilotAssistant: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [inputMessage, setInputMessage] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const navigate = useNavigate();
  const { token } = useAuth();
  const { selectedWarehouse } = useWarehouse();
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const [messages, setMessages] = useState<Message[]>([
    {
      id: 'm-1',
      sender: 'AI',
      text: 'Xin chào! Tôi là Trợ Lý Điều Phối & Quản Trị Kho CityMart (tích hợp RAG pgvector & dữ liệu kho thời gian thực). Bạn có thể hỏi tôi về lô cận hạn, tồn kho từng kệ, tài xế, đối soát COD, nhiệt độ IoT hoặc quy trình vận hành. Bạn cần hỗ trợ gì?',
      timestamp: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
    },
  ]);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    if (isOpen) {
      scrollToBottom();
    }
  }, [messages, isOpen]);

  const handleSendMessage = async (textToSend?: string) => {
    const query = (textToSend || inputMessage).trim();
    if (!query || isTyping) return;

    const userMsg: Message = {
      id: `usr-${Date.now()}`,
      sender: 'USER',
      text: query,
      timestamp: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInputMessage('');
    setIsTyping(true);

    try {
      const whCode = selectedWarehouse?.code && selectedWarehouse.code !== 'ALL' ? selectedWarehouse.code : 'WH-006';
      const res = await fetch(`${getApiHost(3004)}/chat/ops/ask`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          query,
          warehouseCode: whCode,
          history: nextHistory.slice(-10).map(m => ({ sender: m.sender, text: m.text })),
        }),
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const data = await res.json();
      const actionButtons = Array.isArray(data.suggestedRoutes)
        ? data.suggestedRoutes.map((r: any) => ({
            label: r.label,
            action: () => navigate(r.path),
            color: r.color || '#0f766e',
          }))
        : undefined;

      const aiMsg: Message = {
        id: `ai-${Date.now()}`,
        sender: 'AI',
        text: sanitizePlainText(data.text || 'Chưa có phản hồi từ hệ thống AI.'),
        timestamp: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
        actionButtons,
      };
      setMessages(prev => [...prev, aiMsg]);
    } catch (err: any) {
      const errMsg: Message = {
        id: `ai-${Date.now()}`,
        sender: 'AI',
        text: sanitizePlainText(
          `Không thể kết nối tới Trợ lý AI (${err?.message || 'Lỗi mạng'}). Bạn có thể mở trực tiếp mục Tồn kho, Điều phối đơn hoặc Báo cáo để kiểm tra số liệu.`,
        ),
        timestamp: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
        actionButtons: [
          { label: 'Kiểm Tra Tồn Kho', action: () => navigate('/inventory'), color: '#0f766e' },
          { label: 'Điều Phối Đơn Hàng', action: () => navigate('/order-dispatch'), color: '#0284c7' },
        ],
      };
      setMessages(prev => [...prev, errMsg]);
    } finally {
      setIsTyping(false);
    }
  };

  return (
    <>
      {/* Floating Launcher Button */}
      {!isOpen && (
        <button
          onClick={() => setIsOpen(true)}
          style={{
            position: 'fixed',
            bottom: '20px',
            right: '20px',
            zIndex: 500,
            backgroundColor: '#0f172a',
            color: '#ffffff',
            border: '1px solid #334155',
            borderRadius: '8px',
            padding: '8px 14px',
            boxShadow: '0 4px 14px rgba(0, 0, 0, 0.15)',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            transition: 'background-color 0.15s ease',
          }}
        >
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <Bot size={18} color="#94a3b8" />
            <span
              style={{
                position: 'absolute',
                top: '-2px',
                right: '-2px',
                width: '6px',
                height: '6px',
                borderRadius: '50%',
                backgroundColor: '#10b981',
              }}
            />
          </div>
          <div style={{ textAlign: 'left' }}>
            <div style={{ fontSize: '12.5px', fontWeight: 600, color: '#ffffff' }}>
              Trợ Lý Điều Phối
            </div>
            <div style={{ fontSize: '10.5px', color: '#94a3b8' }}>
              Hỗ trợ vận hành kho
            </div>
          </div>
        </button>
      )}

      {/* Expanded Assistant Modal Window */}
      {isOpen && (
        <div
          style={{
            position: 'fixed',
            bottom: '24px',
            right: '24px',
            width: '420px',
            maxWidth: 'calc(100vw - 32px)',
            height: '580px',
            maxHeight: 'calc(100vh - 48px)',
            backgroundColor: '#ffffff',
            borderRadius: '12px',
            boxShadow: '0 12px 32px rgba(0, 0, 0, 0.18)',
            zIndex: 9999,
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            border: '1px solid #cbd5e1',
          }}
        >
          {/* Header */}
          <div
            style={{
              padding: '14px 18px',
              backgroundColor: '#0f172a',
              color: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              borderBottom: '1px solid #1e293b',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '6px',
                  backgroundColor: '#1e293b',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  border: '1px solid #334155',
                }}
              >
                <Bot size={18} color="#94a3b8" />
              </div>
              <div>
                <div style={{ fontSize: '13.5px', fontWeight: 600, color: '#ffffff' }}>
                  Trợ Lý Điều Phối Kho Hàng
                </div>
                <div style={{ fontSize: '11px', color: '#94a3b8' }}>
                  CityMart Operations Assistant
                </div>
              </div>
            </div>

            <button
              onClick={() => setIsOpen(false)}
              style={{
                backgroundColor: 'transparent',
                color: '#94a3b8',
                border: 'none',
                padding: '6px',
                borderRadius: '6px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <X size={18} />
            </button>
          </div>

          {/* Quick Prompts Carousel */}
          <div
            style={{
              padding: '8px 12px',
              backgroundColor: '#f8fafc',
              borderBottom: '1px solid #e2e8f0',
              display: 'flex',
              gap: '6px',
              overflowX: 'auto',
              whiteSpace: 'nowrap',
            }}
          >
            {QUICK_PROMPTS.map((prompt, idx) => (
              <button
                key={idx}
                onClick={() => handleSendMessage(prompt)}
                style={{
                  backgroundColor: '#ffffff',
                  border: '1px solid #cbd5e1',
                  borderRadius: '6px',
                  padding: '4px 10px',
                  fontSize: '11px',
                  fontWeight: 500,
                  color: '#334155',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                {prompt}
              </button>
            ))}
          </div>

          {/* Chat Messages Log */}
          <div
            style={{
              flex: 1,
              overflowY: 'auto',
              padding: '16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
              backgroundColor: '#f8fafc',
            }}
          >
            {messages.map(msg => (
              <div
                key={msg.id}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: msg.sender === 'USER' ? 'flex-end' : 'flex-start',
                }}
              >
                <div
                  style={{
                    maxWidth: '85%',
                    backgroundColor: msg.sender === 'USER' ? '#0f766e' : '#ffffff',
                    color: msg.sender === 'USER' ? '#ffffff' : '#0f172a',
                    padding: '10px 14px',
                    borderRadius: '8px',
                    fontSize: '12.5px',
                    lineHeight: '1.5',
                    boxShadow: '0 1px 2px rgba(0,0,0,0.05)',
                    border: msg.sender === 'USER' ? 'none' : '1px solid #e2e8f0',
                    whiteSpace: 'pre-wrap',
                  }}
                >
                  {msg.text}
                </div>

                {/* Optional Action Buttons attached to message */}
                {msg.actionButtons && msg.actionButtons.length > 0 && (
                  <div style={{ display: 'flex', gap: '6px', marginTop: '8px', flexWrap: 'wrap' }}>
                    {msg.actionButtons.map((btn, bIdx) => (
                      <button
                        key={bIdx}
                        onClick={btn.action}
                        style={{
                          backgroundColor: '#ffffff',
                          color: btn.color || '#0f766e',
                          border: `1px solid ${btn.color || '#0f766e'}`,
                          borderRadius: '6px',
                          padding: '4px 10px',
                          fontSize: '11px',
                          fontWeight: 600,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '4px',
                        }}
                      >
                        <span>{btn.label}</span>
                        <ChevronRight size={12} />
                      </button>
                    ))}
                  </div>
                )}

                <span style={{ fontSize: '10px', color: '#94a3b8', marginTop: '3px', padding: '0 4px' }}>
                  {msg.timestamp}
                </span>
              </div>
            ))}

            {isTyping && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#64748b', fontSize: '12px' }}>
                <RefreshCw size={12} className="spin" />
                <span>Đang tra cứu dữ liệu...</span>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Input Box */}
          <div
            style={{
              padding: '12px 14px',
              backgroundColor: '#ffffff',
              borderTop: '1px solid #e2e8f0',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <input
              type="text"
              placeholder="Nhập yêu cầu tra cứu hoặc điều phối..."
              value={inputMessage}
              onChange={e => setInputMessage(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleSendMessage()}
              style={{
                flex: 1,
                border: '1px solid #cbd5e1',
                borderRadius: '6px',
                padding: '8px 12px',
                fontSize: '12.5px',
                outline: 'none',
                color: '#0f172a',
              }}
            />
            <button
              onClick={() => handleSendMessage()}
              disabled={!inputMessage.trim()}
              style={{
                backgroundColor: inputMessage.trim() ? '#0f766e' : '#e2e8f0',
                color: inputMessage.trim() ? '#ffffff' : '#94a3b8',
                border: 'none',
                borderRadius: '6px',
                padding: '8px 14px',
                cursor: inputMessage.trim() ? 'pointer' : 'default',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Send size={15} />
            </button>
          </div>
        </div>
      )}
    </>
  );
};
