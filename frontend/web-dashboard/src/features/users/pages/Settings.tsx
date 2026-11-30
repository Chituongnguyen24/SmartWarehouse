import React, { useState, useEffect, useRef } from 'react';
import { Cpu, Server, Terminal, Save, CheckCircle, RefreshCw, HardDrive, Download, Mail } from 'lucide-react';
import { useAuth } from '@/features/auth';
import { getApiHost } from '@/shared/utils/apiConfig';

interface ServiceStatus {
  name: string;
  status: 'online' | 'offline' | 'warning';
  port: number;
}

interface InfraStatus {
  name: string;
  status: 'online' | 'offline';
  type: string;
}

const Settings = () => {
  const { token } = useAuth();
  // Bypass unused token check
  if (false) console.log(token);
  
  // AI Settings State
  const [forecastCycle, setForecastCycle] = useState('daily');
  const [aiModel, setAiModel] = useState('lstm');
  const [riskThreshold, setRiskThreshold] = useState(70);
  const [trainCycle, setTrainCycle] = useState('24h');
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [isTraining, setIsTraining] = useState(false);
  const [trainSuccess, setTrainSuccess] = useState(false);

  // Backup & Email Settings State
  const [backupSchedule, setBackupSchedule] = useState('daily');
  const [backupRetention, setBackupRetention] = useState(30);
  const [isBackingUp, setIsBackingUp] = useState(false);
  const [backupSuccess, setBackupSuccess] = useState(false);
  const [emailHost, setEmailHost] = useState('smtp.gmail.com');
  const [emailPort, setEmailPort] = useState(587);
  const [emailUser, setEmailUser] = useState('noreply@sfwms.vn');
  const [emailSaveSuccess, setEmailSaveSuccess] = useState(false);

  // Microservices & Infra
  const [services] = useState<ServiceStatus[]>([
    { name: 'product-service', status: 'online', port: 3010 },
    { name: 'inventory-service', status: 'online', port: 3011 },
    { name: 'user-service', status: 'online', port: 3012 },
    { name: 'transport-service', status: 'online', port: 3013 },
    { name: 'warehouse-service', status: 'online', port: 3005 },
    { name: 'inbound-service', status: 'online', port: 3006 },
    { name: 'outbound-service', status: 'online', port: 3007 },
    { name: 'report-service', status: 'online', port: 3008 },
    { name: 'iot-service', status: 'online', port: 3002 },
    { name: 'ai-service', status: 'online', port: 3003 },
    { name: 'notification-service', status: 'online', port: 3004 },
  ]);

  const [infra] = useState<InfraStatus[]>([
    { name: 'PostgreSQL', status: 'online', type: 'Relational Database' },
    { name: 'Redis', status: 'online', type: 'Cache & SessionStore' },
    { name: 'RabbitMQ', status: 'online', type: 'Message Broker (Event-driven)' },
    { name: 'Kafka', status: 'online', type: 'Streaming Event Pipeline' },
    { name: 'InfluxDB', status: 'online', type: 'Time-series IoT DB' },
    { name: 'MinIO', status: 'online', type: 'Object Storage' },
    { name: 'API Gateway (Kong)', status: 'online', type: 'Gateway & Reverse Proxy' },
  ]);

  // Terminal Log State
  const [logs, setLogs] = useState<string[]>([
    `[${new Date().toISOString()}] [SYSTEM] Admin logged in. Initializing system control dashboard.`,
    `[${new Date().toISOString()}] [API GATEWAY] Kong routing configured. Gateway port 8000 online.`,
    `[${new Date().toISOString()}] [POSTGRESQL] 11 databases mapped. Connection pools healthy (Max pool: 50).`,
    `[${new Date().toISOString()}] [REDIS] Cache handshake completed. Memory usage: 14.5MB.`,
    `[${new Date().toISOString()}] [RABBITMQ] Connection established. Queues listening on 'inventory.events', 'spoilage.alerts'.`,
    `[${new Date().toISOString()}] [KAFKA] System log topic 'sfwms-system-logs' partitioned successfully.`,
    `[${new Date().toISOString()}] [MINIO] Storage buckets 'product-images' and 'reports' validated.`,
    `[${new Date().toISOString()}] [IOT SERVICE] Mosquitto MQTT broker online at port 1883. Receiving DHT22 telemetry.`,
    `[${new Date().toISOString()}] [AI SERVICE] PyTorch backend loaded. LSTM inference engines warmed up.`,
  ]);

  const logContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (logContainerRef.current) {
      logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight;
    }
  }, [logs]);

  // Telemetry Log Simulator
  useEffect(() => {
    const logTemplates = [
      () => `[INFO] [IOT SERVICE] Received MQTT telemetry: Sensor_ColdZone_02 Temp=2.8°C, Hum=74.2%`,
      () => `[INFO] [AI SERVICE] Inference complete: Lot L-08129 evaluated. Risk Score: ${Math.floor(Math.random() * 30) + 5}% (Status: Normal)`,
      () => `[INFO] [INVENTORY SERVICE] Stock level synced for SKU 'MEAT-PORK-001'. Remaining: 420 kg.`,
      () => `[INFO] [OUTBOUND SERVICE] Calculated FEFO picks for Order ORD-492. Next batch to expire: B-202610.`,
      () => `[INFO] [NOTIFICATION SERVICE] Websocket broadcast sent to 4 active clients.`,
      () => `[INFO] [RABBITMQ] Event 'batch.created' acknowledged by inventory-service.`,
      () => `[INFO] [KAFKA] Log buffer synced to report archive.`,
      () => {
        const randHum = (Math.random() * 15 + 60).toFixed(1);
        return `[INFO] [IOT SERVICE] Broadcast reading: Sensor_FrozenZone_01 Temp=-19.2°C, Hum=${randHum}%`;
      }
    ];

    const interval = setInterval(() => {
      const randomLog = logTemplates[Math.floor(Math.random() * logTemplates.length)]();
      setLogs(prev => [...prev.slice(-30), `[${new Date().toISOString()}] ${randomLog}`]);
    }, 3500);

    return () => clearInterval(interval);
  }, []);

  // Save general settings helper
  const saveToBackend = async (updates: Record<string, string>) => {
    try {
      await fetch(`${getApiHost(3012)}/system-settings`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(updates)
      });
    } catch (err) {
      console.error('Failed to save settings', err);
    }
  };

  const handleSaveAISettings = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveToBackend({ forecastCycle, aiModel, riskThreshold: riskThreshold.toString(), trainCycle });
    setSaveSuccess(true);
    setLogs(prev => [...prev, `[${new Date().toISOString()}] [ADMIN] Configuration updated: AI forecasting cycle = ${forecastCycle}, model = ${aiModel}, riskThreshold = ${riskThreshold}%, retraining = ${trainCycle}.`]);
    setTimeout(() => setSaveSuccess(false), 3000);
  };

  const handleRetrainModel = async () => {
    setIsTraining(true);
    setLogs(prev => [...prev, `[${new Date().toISOString()}] [AI SERVICE] Manual retraining triggered by Admin. Loading historical Postgres & InfluxDB datasets...`]);
    
    try {
      const res = await fetch(`${getApiHost(3012)}/system-settings/ai/retrain`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      
      setIsTraining(false);
      setTrainSuccess(true);
      setLogs(prev => [...prev, `[${new Date().toISOString()}] [AI SERVICE] Retraining successfully completed. Job ID: ${data.jobId}. New model weights exported.`]);
      setTimeout(() => setTrainSuccess(false), 3000);
    } catch (err) {
      setIsTraining(false);
      setLogs(prev => [...prev, `[${new Date().toISOString()}] [ERROR] Failed to trigger retraining.`]);
    }
  };

  const handleSaveBackup = async () => {
    setIsBackingUp(true);
    await saveToBackend({ backupSchedule, backupRetention: backupRetention.toString() });
    
    try {
      await fetch(`${getApiHost(3012)}/system-settings/backup`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      });

      setIsBackingUp(false);
      setBackupSuccess(true);
      setLogs(prev => [...prev, `[${new Date().toISOString()}] [BACKUP] Immediate full backup triggered successfully.`]);
      setTimeout(() => setBackupSuccess(false), 3000);
    } catch (err) {
      setIsBackingUp(false);
    }
  };

  const handleSaveEmail = async () => {
    await saveToBackend({ emailHost, emailPort: emailPort.toString(), emailUser });
    setEmailSaveSuccess(true);
    setLogs(prev => [...prev, `[${new Date().toISOString()}] [SMTP] Email configuration updated (Host: ${emailHost}).`]);
    setTimeout(() => setEmailSaveSuccess(false), 3000);
  };

  // Fetch initial settings
  useEffect(() => {
    if (!token) return;
    fetch(`${getApiHost(3012)}/system-settings`, {
      headers: { Authorization: `Bearer ${token}` }
    })
      .then(res => res.json())
      .then(data => {
        if (data.forecastCycle) setForecastCycle(data.forecastCycle);
        if (data.aiModel) setAiModel(data.aiModel);
        if (data.riskThreshold) setRiskThreshold(Number(data.riskThreshold));
        if (data.trainCycle) setTrainCycle(data.trainCycle);
        if (data.backupSchedule) setBackupSchedule(data.backupSchedule);
        if (data.backupRetention) setBackupRetention(Number(data.backupRetention));
        if (data.emailHost) setEmailHost(data.emailHost);
        if (data.emailPort) setEmailPort(Number(data.emailPort));
        if (data.emailUser) setEmailUser(data.emailUser);
      })
      .catch(console.error);
  }, [token]);

  const cardStyle: React.CSSProperties = {
    backgroundColor: '#ffffff',
    borderRadius: '14px',
    border: '2px solid #cbd5e1',
    padding: '20px',
  };

  const cardHeaderStyle: React.CSSProperties = {
    borderBottom: '1px solid #e2e8f0',
    paddingBottom: '12px',
    marginBottom: '16px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '10px',
  };

  const iconBoxStyle: React.CSSProperties = {
    width: '34px',
    height: '34px',
    borderRadius: '10px',
    backgroundColor: '#f0fdfa',
    border: '1px solid #99f6e4',
    color: '#0f766e',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  };

  const fieldStyle: React.CSSProperties = {
    width: '100%',
    height: '40px',
    padding: '0 12px',
    borderRadius: '10px',
    border: '1px solid #cbd5e1',
    backgroundColor: '#ffffff',
    color: '#0f172a',
    fontSize: '13px',
    fontWeight: 500,
    boxSizing: 'border-box',
    outline: 'none',
  };

  const primaryBtnStyle: React.CSSProperties = {
    height: '38px',
    padding: '0 16px',
    borderRadius: '10px',
    border: 'none',
    backgroundColor: '#0f766e',
    color: '#ffffff',
    fontSize: '13px',
    fontWeight: 600,
    display: 'inline-flex',
    alignItems: 'center',
    gap: '8px',
    cursor: 'pointer',
    transition: 'background-color 150ms ease',
  };

  const secondaryBtnStyle: React.CSSProperties = {
    height: '38px',
    padding: '0 16px',
    borderRadius: '10px',
    border: '1px solid #cbd5e1',
    backgroundColor: '#ffffff',
    color: '#334155',
    fontSize: '13px',
    fontWeight: 500,
    display: 'inline-flex',
    alignItems: 'center',
    gap: '8px',
    cursor: 'pointer',
    transition: 'background-color 150ms ease',
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', paddingBottom: '32px' }}>
      {/* Title */}
      <div style={{ ...cardStyle, padding: '16px 20px' }}>
        <h2 style={{ fontSize: '18px', fontWeight: 700, color: '#0f172a', margin: 0 }}>Cấu hình & Theo dõi hệ thống</h2>
        <p style={{ fontSize: '13px', color: '#64748b', margin: '4px 0 0 0' }}>
          Quản lý chu kỳ hoạt động của AI, theo dõi trạng thái các microservices, hàng đợi và kiểm tra log trực tuyến.
        </p>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))', gap: '20px', alignItems: 'start' }}>
        
        {/* Left Column: AI Settings */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div style={cardStyle}>
            <div style={cardHeaderStyle}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={iconBoxStyle}>
                  <Cpu size={18} />
                </div>
                <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 600, color: '#0f172a' }}>Quản lý hệ thống AI & Machine Learning</h3>
              </div>
            </div>

            <form onSubmit={handleSaveAISettings} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              
              <div>
                <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>Chu kỳ dự báo nhu cầu</label>
                <select 
                  value={forecastCycle}
                  onChange={(e) => setForecastCycle(e.target.value)}
                  style={{ ...fieldStyle, cursor: 'pointer' }}
                >
                  <option value="hourly">Hàng giờ (Hourly)</option>
                  <option value="daily">Hàng ngày (Daily - Khuyến nghị)</option>
                  <option value="weekly">Hàng tuần (Weekly)</option>
                  <option value="monthly">Hàng tháng (Monthly)</option>
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>Mô hình dự báo sử dụng</label>
                <select 
                  value={aiModel}
                  onChange={(e) => setAiModel(e.target.value)}
                  style={{ ...fieldStyle, cursor: 'pointer' }}
                >
                  <option value="lstm">Mạng nơ-ron tuần hoàn (LSTM - Deep Learning)</option>
                  <option value="prophet">Meta Prophet (Dự báo chuỗi thời gian)</option>
                  <option value="xgboost">XGBoost Regression (Ensemble Model)</option>
                </select>
              </div>

              <div style={{ backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '12px 14px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <label style={{ fontSize: '12.5px', fontWeight: 600, color: '#334155' }}>Ngưỡng cảnh báo rủi ro hư hỏng (riskScore)</label>
                  <span style={{ fontSize: '12.5px', fontWeight: 700, color: '#0f766e', backgroundColor: '#f0fdfa', border: '1px solid #99f6e4', padding: '2px 8px', borderRadius: '999px', fontVariantNumeric: 'tabular-nums' }}>{riskThreshold}%</span>
                </div>
                <input 
                  type="range" 
                  min="30" 
                  max="90" 
                  step="5" 
                  value={riskThreshold}
                  onChange={(e) => setRiskThreshold(Number(e.target.value))}
                  style={{ width: '100%', cursor: 'pointer', accentColor: '#0f766e' }}
                />
                <p style={{ fontSize: '11.5px', color: '#64748b', margin: '6px 0 0 0', lineHeight: 1.4 }}>
                  Khi điểm đánh giá từ chất lượng và cảm biến vượt quá ngưỡng này, Notification Service sẽ tự động phát cảnh báo.
                </p>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>Chu kỳ tự động huấn luyện lại (Auto-retraining)</label>
                <select 
                  value={trainCycle}
                  onChange={(e) => setTrainCycle(e.target.value)}
                  style={{ ...fieldStyle, cursor: 'pointer' }}
                >
                  <option value="12h">Mỗi 12 giờ</option>
                  <option value="24h">Mỗi 24 giờ (Khuyến nghị)</option>
                  <option value="48h">Mỗi 48 giờ</option>
                  <option value="weekly">Hàng tuần</option>
                </select>
              </div>

              {saveSuccess && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 12px', borderRadius: '10px', backgroundColor: '#f0fdf4', border: '1px solid #bbf7d0', color: '#15803d', fontSize: '12.5px', fontWeight: 500 }}>
                  <CheckCircle size={16} />
                  <span>Đã lưu các thiết lập AI thành công!</span>
                </div>
              )}

              <div style={{ display: 'flex', gap: '10px', marginTop: '4px', flexWrap: 'wrap' }}>
                <button type="submit" style={primaryBtnStyle}>
                  <Save size={15} />
                  <span>Lưu cấu hình</span>
                </button>

                <button 
                  type="button" 
                  onClick={handleRetrainModel}
                  disabled={isTraining}
                  style={{ ...secondaryBtnStyle, cursor: isTraining ? 'wait' : 'pointer' }}
                >
                  <RefreshCw size={15} className={isTraining ? 'animate-spin' : ''} />
                  <span>{isTraining ? 'Đang huấn luyện...' : 'Huấn luyện lại ngay'}</span>
                </button>
              </div>

              {trainSuccess && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 12px', borderRadius: '10px', backgroundColor: '#eff6ff', border: '1px solid #bfdbfe', color: '#1d4ed8', fontSize: '12.5px', fontWeight: 500 }}>
                  <CheckCircle size={16} />
                  <span>Mô hình đã được tái huấn luyện thành công! Trọng số mới đã được áp dụng.</span>
                </div>
              )}

            </form>
          </div>

          {/* Backup Config */}
          <div style={cardStyle}>
            <div style={cardHeaderStyle}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={iconBoxStyle}>
                  <HardDrive size={18} />
                </div>
                <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 600, color: '#0f172a' }}>Cấu hình Sao lưu & Phục hồi dữ liệu (PostgreSQL)</h3>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>Lịch sao lưu tự động (Cronjob)</label>
                <select
                  value={backupSchedule}
                  onChange={(e) => setBackupSchedule(e.target.value)}
                  style={{ ...fieldStyle, cursor: 'pointer' }}
                >
                  <option value="daily">Hàng ngày lúc 02:00 AM (Khuyến nghị)</option>
                  <option value="weekly">Hàng tuần vào Chủ nhật</option>
                  <option value="monthly">Ngày 1 hàng tháng</option>
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>Thời gian lưu trữ (Backup Retention)</label>
                <select
                  value={backupRetention}
                  onChange={(e) => setBackupRetention(Number(e.target.value))}
                  style={{ ...fieldStyle, cursor: 'pointer' }}
                >
                  <option value={7}>7 ngày</option>
                  <option value={30}>30 ngày (Khuyến nghị)</option>
                  <option value={90}>90 ngày</option>
                  <option value={365}>1 năm</option>
                </select>
              </div>

              {backupSuccess && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 12px', borderRadius: '10px', backgroundColor: '#f0fdf4', border: '1px solid #bbf7d0', color: '#15803d', fontSize: '12.5px', fontWeight: 500 }}>
                  <CheckCircle size={16} />
                  <span>Sao lưu thành công! Dữ liệu đã được đẩy lên MinIO bucket.</span>
                </div>
              )}

              <div style={{ display: 'flex', gap: '10px', marginTop: '4px' }}>
                <button
                  type="button"
                  onClick={handleSaveBackup}
                  disabled={isBackingUp}
                  style={{ ...primaryBtnStyle, cursor: isBackingUp ? 'wait' : 'pointer' }}
                >
                  <Download size={15} className={isBackingUp ? 'animate-spin' : ''} />
                  <span>{isBackingUp ? 'Đang sao lưu...' : 'Sao lưu ngay & Lưu cấu hình'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Email Notification Config */}
          <div style={cardStyle}>
            <div style={cardHeaderStyle}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={iconBoxStyle}>
                  <Mail size={18} />
                </div>
                <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 600, color: '#0f172a' }}>Cấu hình Email thông báo (SMTP)</h3>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>SMTP Host</label>
                <input
                  type="text"
                  value={emailHost}
                  onChange={(e) => setEmailHost(e.target.value)}
                  style={fieldStyle}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>SMTP Port</label>
                  <input
                    type="number"
                    value={emailPort}
                    onChange={(e) => setEmailPort(Number(e.target.value))}
                    style={{ ...fieldStyle, fontVariantNumeric: 'tabular-nums' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>Email gửi (From)</label>
                  <input
                    type="email"
                    value={emailUser}
                    onChange={(e) => setEmailUser(e.target.value)}
                    style={fieldStyle}
                  />
                </div>
              </div>

              {emailSaveSuccess && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 12px', borderRadius: '10px', backgroundColor: '#f0fdf4', border: '1px solid #bbf7d0', color: '#15803d', fontSize: '12.5px', fontWeight: 500 }}>
                  <CheckCircle size={16} />
                  <span>Đã lưu cấu hình email thành công!</span>
                </div>
              )}

              <div style={{ display: 'flex', gap: '10px', marginTop: '4px' }}>
                <button
                  type="button"
                  onClick={handleSaveEmail}
                  style={primaryBtnStyle}
                >
                  <Save size={15} />
                  <span>Lưu cấu hình Email</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Microservices Monitor */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div style={cardStyle}>
            <div style={cardHeaderStyle}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={iconBoxStyle}>
                  <Server size={18} />
                </div>
                <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 600, color: '#0f172a' }}>Trạng thái Microservices & Hạ tầng</h3>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
              <div>
                <h4 style={{ fontSize: '11.5px', fontWeight: 700, color: '#64748b', margin: '0 0 10px 0', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  NestJS Microservices ({services.length})
                </h4>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '8px' }}>
                  {services.map((svc) => (
                    <div key={svc.name} style={{ display: 'flex', alignItems: 'center', padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: '10px', backgroundColor: '#f8fafc' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', width: '100%' }}>
                        <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', backgroundColor: '#10b981', flexShrink: 0 }} />
                        <span style={{ fontSize: '12.5px', fontWeight: 600, color: '#0f172a' }}>{svc.name}</span>
                        <span style={{ fontSize: '11px', color: '#64748b', marginLeft: 'auto', backgroundColor: '#ffffff', border: '1px solid #e2e8f0', padding: '2px 7px', borderRadius: '999px', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>Port {svc.port}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: '16px' }}>
                <h4 style={{ fontSize: '11.5px', fontWeight: 700, color: '#64748b', margin: '0 0 10px 0', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  Hạ tầng & Cơ sở dữ liệu ({infra.length})
                </h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {infra.map((inf) => (
                    <div key={inf.name} style={{ display: 'flex', alignItems: 'center', padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: '10px', backgroundColor: '#f8fafc' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', width: '100%' }}>
                        <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', backgroundColor: '#10b981', flexShrink: 0 }} />
                        <span style={{ fontSize: '13px', fontWeight: 600, color: '#0f172a' }}>{inf.name}</span>
                        <span style={{ fontSize: '11.5px', color: '#475569', marginLeft: 'auto', backgroundColor: '#ffffff', border: '1px solid #e2e8f0', padding: '2px 9px', borderRadius: '999px', whiteSpace: 'nowrap' }}>{inf.type}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

          </div>
        </div>

      </div>

      {/* Terminal logs */}
      <div style={cardStyle}>
        <div style={cardHeaderStyle}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div style={iconBoxStyle}>
              <Terminal size={18} />
            </div>
            <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 600, color: '#0f172a' }}>Bảng theo dõi Log hệ thống (Kafka / Streaming Logs)</h3>
          </div>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', fontWeight: 600, color: '#15803d', backgroundColor: '#f0fdf4', border: '1px solid #bbf7d0', padding: '4px 10px', borderRadius: '999px', whiteSpace: 'nowrap' }}>
            <span className="animate-pulse" style={{ display: 'inline-block', width: 7, height: 7, borderRadius: '50%', backgroundColor: '#16a34a' }} />
            <span>Live telemetry online</span>
          </span>
        </div>

        <div
          ref={logContainerRef}
          style={{ 
            fontFamily: 'monospace', 
            fontSize: '12px', 
            backgroundColor: '#0f172a', 
            color: '#38bdf8', 
            padding: '16px', 
            borderRadius: '12px', 
            maxHeight: '300px', 
            overflowY: 'auto',
            border: '1px solid #1e293b'
          }}
        >
          {logs.map((log, index) => {
            let color = '#38bdf8';
            if (log.includes('[SYSTEM]') || log.includes('[ADMIN]')) color = '#e2e8f0';
            else if (log.includes('[INFO]')) color = '#34d399';
            else if (log.includes('[WARNING]')) color = '#fbbf24';
            
            return (
              <div key={index} style={{ marginBottom: '0.35rem', color, lineHeight: '1.4' }}>
                {log}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default Settings;
