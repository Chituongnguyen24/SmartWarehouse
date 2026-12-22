import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, BellOff, Volume2, VolumeX, ExternalLink } from 'lucide-react';
import { getApiHost } from '@/shared/utils/apiConfig';

interface ClimateStatus {
  zoneName?: string;
  temperature: number;
  humidity: number;
  safeEnvelope?: {
    minTemp: number;
    maxTemp: number;
    minHumidity: number;
    maxHumidity: number;
  };
  sensorStatus: 'NORMAL' | 'VIOLATION' | 'DISCONNECTED';
  isAlarmActive: boolean;
  alarmReason: string | null;
  violationDurationSeconds?: number;
  isSilenced?: boolean;
  silencedRemainingSeconds?: number;
}

export const GlobalClimateAlarmBanner = () => {
  const navigate = useNavigate();
  const [climate, setClimate] = useState<ClimateStatus | null>(null);
  const [webMuted, setWebMuted] = useState(false);
  const [silencing, setSilencing] = useState(false);
  const audioCtxRef = useRef<AudioContext | null>(null);

  const iotBaseUrl = `${getApiHost(3002)}/climate`;

  const fetchClimate = async (signal?: AbortSignal) => {
    try {
      const res = await fetch(`${iotBaseUrl}/status`, { signal });
      if (!res.ok) return;
      const data = await res.json();
      if (data && typeof data.temperature === 'number') {
        setClimate(data);
      }
    } catch {
      // Ignore network/abort errors quietly when iot-service is unavailable
    }
  };

  useEffect(() => {
    const abort = new AbortController();
    fetchClimate(abort.signal);
    const timer = setInterval(() => fetchClimate(abort.signal), 3000);
    return () => {
      abort.abort();
      clearInterval(timer);
    };
  }, [iotBaseUrl]);

  const isViolating = Boolean(
    climate && (climate.isAlarmActive || climate.sensorStatus === 'VIOLATION')
  );
  const shouldPlaySiren = Boolean(isViolating && !climate?.isSilenced && !webMuted);

  // Unlock AudioContext on first user interaction if browser blocked autoplay
  useEffect(() => {
    const resumeAudio = () => {
      if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
        audioCtxRef.current.resume().catch(() => {});
      }
    };
    window.addEventListener('pointerdown', resumeAudio);
    window.addEventListener('keydown', resumeAudio);
    return () => {
      window.removeEventListener('pointerdown', resumeAudio);
      window.removeEventListener('keydown', resumeAudio);
    };
  }, []);

  // Continuous alarm beep loop while threshold violation / emergency alarm is active
  useEffect(() => {
    if (!shouldPlaySiren) return;

    const playBeep = () => {
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (!AudioCtx) return;
        if (!audioCtxRef.current) {
          audioCtxRef.current = new AudioCtx();
        }
        const ctx = audioCtxRef.current;
        if (ctx.state === 'suspended') {
          ctx.resume().catch(() => {});
        }
        if (ctx.state !== 'running') return;

        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(880, now);
        osc.frequency.setValueAtTime(660, now + 0.18);

        gain.gain.setValueAtTime(0.001, now);
        gain.gain.exponentialRampToValueAtTime(0.12, now + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.45);
      } catch {
        // Ignore audio errors
      }
    };

    playBeep();
    const sirenTimer = setInterval(playBeep, 2200);
    return () => clearInterval(sirenTimer);
  }, [shouldPlaySiren]);

  const handleSilence60s = async () => {
    if (silencing) return;
    setSilencing(true);
    try {
      await fetch(`${iotBaseUrl}/alarm/silence`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ durationSeconds: 60 }),
      });
      await fetchClimate();
    } catch {
      // Ignore
    } finally {
      setSilencing(false);
    }
  };

  if (!isViolating || !climate) return null;

  const env = climate.safeEnvelope;
  const isEmergency = climate.isAlarmActive;

  return (
    <div
      role="alert"
      style={{
        background: isEmergency
          ? 'linear-gradient(90deg, #991b1b 0%, #dc2626 50%, #991b1b 100%)'
          : 'linear-gradient(90deg, #b45309 0%, #d97706 50%, #b45309 100%)',
        color: '#ffffff',
        padding: '10px 20px',
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '12px',
        borderBottom: '2px solid rgba(255,255,255,0.28)',
        boxShadow: '0 4px 14px rgba(153, 27, 27, 0.35)',
        zIndex: 40,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0, flex: 1 }}>
        <div
          style={{
            width: '34px',
            height: '34px',
            borderRadius: '8px',
            backgroundColor: 'rgba(255,255,255,0.18)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
            animation: 'pulse 1.2s infinite',
          }}
        >
          <AlertTriangle size={19} color="#ffffff" />
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: '13px', fontWeight: 800, letterSpacing: '0.02em', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span>
              {isEmergency
                ? 'CẢNH BÁO KHẨN CẤP IOT: VƯỢT NGƯỠNG CHUỖI LẠNH!'
                : `CẢNH BÁO IOT: ĐANG VƯỢT NGƯỠNG (${climate.violationDurationSeconds || 0}s)`}
            </span>
            <span
              style={{
                backgroundColor: 'rgba(0,0,0,0.25)',
                padding: '2px 8px',
                borderRadius: '999px',
                fontSize: '11.5px',
                fontWeight: 700,
              }}
            >
              {climate.temperature.toFixed(1)}°C • {climate.humidity.toFixed(0)}%
              {env ? ` (Ngưỡng: ${env.minTemp}–${env.maxTemp}°C)` : ''}
            </span>
            {climate.isSilenced && (
              <span
                style={{
                  backgroundColor: '#fef3c7',
                  color: '#92400e',
                  padding: '2px 8px',
                  borderRadius: '999px',
                  fontSize: '11px',
                  fontWeight: 700,
                }}
              >
                Tạm tắt còi ({climate.silencedRemainingSeconds || 0}s)
              </span>
            )}
          </div>
          <div style={{ fontSize: '12px', color: 'rgba(255,255,255,0.92)', marginTop: '2px' }}>
            {climate.alarmReason || `${climate.zoneName || 'Kho lạnh'}: Nhiệt độ/độ ẩm vượt ngưỡng an toàn. Vui lòng kiểm tra tủ lạnh & kệ hàng ngay!`}
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
        <button
          type="button"
          onClick={() => setWebMuted(prev => !prev)}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '5px',
            padding: '6px 10px',
            borderRadius: '7px',
            border: '1px solid rgba(255,255,255,0.35)',
            backgroundColor: 'rgba(255,255,255,0.14)',
            color: '#ffffff',
            fontSize: '12px',
            fontWeight: 700,
            cursor: 'pointer',
          }}
          title={webMuted ? 'Bật âm thanh cảnh báo trên trình duyệt' : 'Tắt âm thanh cảnh báo trên trình duyệt'}
        >
          {webMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
          <span>{webMuted ? 'Bật còi Web' : 'Tắt còi Web'}</span>
        </button>

        {isEmergency && !climate.isSilenced && (
          <button
            type="button"
            disabled={silencing}
            onClick={handleSilence60s}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '6px 10px',
              borderRadius: '7px',
              border: '1px solid rgba(255,255,255,0.35)',
              backgroundColor: 'rgba(0,0,0,0.22)',
              color: '#ffffff',
              fontSize: '12px',
              fontWeight: 700,
              cursor: silencing ? 'not-allowed' : 'pointer',
            }}
          >
            <BellOff size={14} />
            <span>{silencing ? 'Đang tắt...' : 'Tạm tắt còi 60s'}</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => navigate('/iot-controller')}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '5px',
            padding: '6px 12px',
            borderRadius: '7px',
            border: 'none',
            backgroundColor: '#ffffff',
            color: '#991b1b',
            fontSize: '12px',
            fontWeight: 800,
            cursor: 'pointer',
          }}
        >
          <span>Mở giám sát IoT</span>
          <ExternalLink size={13} />
        </button>
      </div>
    </div>
  );
};
