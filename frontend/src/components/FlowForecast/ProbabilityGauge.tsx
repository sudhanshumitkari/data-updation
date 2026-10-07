import React from 'react';
import type { HorizonForecast } from './types';
import { TrendingUp, TrendingDown, Minus, ShieldCheck, Zap } from 'lucide-react';

interface ProbabilityGaugeProps {
  forecasts: {
    '10s': HorizonForecast;
    '30s': HorizonForecast;
    '1m': HorizonForecast;
  };
  activeHorizon: '10s' | '30s' | '1m';
  onSelectHorizon: (h: '10s' | '30s' | '1m') => void;
  confidence: number;
}

export const ProbabilityGauge: React.FC<ProbabilityGaugeProps> = ({
  forecasts,
  activeHorizon,
  onSelectHorizon,
  confidence,
}) => {
  const current = forecasts[activeHorizon] || {
    p_up: 0.33,
    p_flat: 0.34,
    p_down: 0.33,
    direction: 'FLAT',
    expected_move_ticks: 0,
    confidence: confidence || 0.75,
  };

  const pUpPct = Math.round(current.p_up * 100);
  const pFlatPct = Math.round(current.p_flat * 100);
  const pDownPct = Math.round(current.p_down * 100);

  const isUp = current.direction === 'UP';
  const isDown = current.direction === 'DOWN';

  return (
    <div className="flow-card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
      {/* Header: Title + Horizon Pills */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Zap size={16} color="#00d2ff" />
          <span style={{ fontSize: '13px', fontWeight: 700, color: '#f8fafc', letterSpacing: '0.5px' }}>
            ORDER FLOW DIRECTION FORECAST
          </span>
        </div>

        {/* Horizon selector buttons */}
        <div style={{ display: 'flex', gap: '4px', background: 'rgba(255,255,255,0.05)', padding: '2px', borderRadius: '6px' }}>
          {(['10s', '30s', '1m'] as const).map((h) => (
            <button
              key={h}
              type="button"
              onClick={() => onSelectHorizon(h)}
              style={{
                background: activeHorizon === h ? '#2962ff' : 'transparent',
                color: activeHorizon === h ? '#fff' : '#94a3b8',
                border: 'none',
                borderRadius: '4px',
                padding: '4px 10px',
                fontSize: '11px',
                fontWeight: 600,
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
            >
              {h}
            </button>
          ))}
        </div>
      </div>

      {/* Main direction pill & expected move */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div
            style={{
              padding: '6px 12px',
              borderRadius: '6px',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              fontWeight: 700,
              fontSize: '14px',
              background: isUp ? 'rgba(0, 230, 118, 0.15)' : isDown ? 'rgba(255, 23, 68, 0.15)' : 'rgba(255, 255, 255, 0.08)',
              color: isUp ? '#00e676' : isDown ? '#ff1744' : '#cbd5e1',
              border: `1px solid ${isUp ? 'rgba(0, 230, 118, 0.3)' : isDown ? 'rgba(255, 23, 68, 0.3)' : 'rgba(255, 255, 255, 0.15)'}`,
            }}
          >
            {isUp && <TrendingUp size={16} />}
            {isDown && <TrendingDown size={16} />}
            {!isUp && !isDown && <Minus size={16} />}
            <span>{current.direction === 'UP' ? 'BULLISH EXPANSION' : current.direction === 'DOWN' ? 'BEARISH PRESSURE' : 'CONSOLIDATION / FLAT'}</span>
          </div>
          <span style={{ fontSize: '11px', color: '#94a3b8' }}>
            Exp Move: <strong style={{ color: isUp ? '#00e676' : isDown ? '#ff1744' : '#f8fafc' }}>{current.expected_move_ticks > 0 ? `+${current.expected_move_ticks}` : current.expected_move_ticks} ticks</strong>
          </span>
        </div>

        {/* Confidence chip */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '5px',
            fontSize: '11px',
            color: '#00d2ff',
            background: 'rgba(0, 210, 255, 0.1)',
            padding: '4px 8px',
            borderRadius: '4px',
            border: '1px solid rgba(0, 210, 255, 0.25)',
          }}
          title="Statistical quality score penalizing wide spreads and thin book levels"
        >
          <ShieldCheck size={13} />
          <span>Conf: {Math.round(current.confidence * 100)}%</span>
        </div>
      </div>

      {/* Probability Distribution Bar */}
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', marginBottom: '6px', fontWeight: 600 }}>
          <span style={{ color: '#00e676' }}>BUY {pUpPct}%</span>
          <span style={{ color: '#94a3b8' }}>FLAT {pFlatPct}%</span>
          <span style={{ color: '#ff1744' }}>SELL {pDownPct}%</span>
        </div>

        <div
          style={{
            height: '10px',
            width: '100%',
            background: 'rgba(255,255,255,0.06)',
            borderRadius: '5px',
            display: 'flex',
            overflow: 'hidden',
          }}
        >
          <div style={{ width: `${pUpPct}%`, background: 'linear-gradient(90deg, #00b0ff, #00e676)', transition: 'width 0.3s ease' }} title={`P(UP) = ${pUpPct}%`} />
          <div style={{ width: `${pFlatPct}%`, background: '#64748b', transition: 'width 0.3s ease' }} title={`P(FLAT) = ${pFlatPct}%`} />
          <div style={{ width: `${pDownPct}%`, background: 'linear-gradient(90deg, #ff5252, #ff1744)', transition: 'width 0.3s ease' }} title={`P(DOWN) = ${pDownPct}%`} />
        </div>
      </div>
    </div>
  );
};

