import React from 'react';
import type { MetricsResult } from './types';
import { Activity, BarChart2, Compass, GitCommit } from 'lucide-react';

interface MiniChartsProps {
  metrics: MetricsResult;
}

export const MiniCharts: React.FC<MiniChartsProps> = ({ metrics }) => {
  const microDist = metrics.microprice_distance_ticks;
  const isMicroBullish = microDist > 0;

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px' }}>
      {/* 1. Microprice vs LTP Card */}
      <div className="flow-kpi-card" style={{ padding: '12px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
          <span style={{ fontSize: '11px', color: '#94a3b8', display: 'flex', alignItems: 'center', gap: '4px' }}>
            <Compass size={13} color="#00d2ff" />
            MICROPRICE BIAS
          </span>
          <span
            style={{
              fontSize: '10px',
              fontWeight: 700,
              color: isMicroBullish ? '#00e676' : '#ff1744',
            }}
          >
            {isMicroBullish ? `+${microDist} Ticks` : `${microDist} Ticks`}
          </span>
        </div>
        <div style={{ fontSize: '16px', fontWeight: 700, color: '#f8fafc', fontFamily: 'monospace' }}>
          ₹{metrics.microprice.toFixed(2)}
        </div>
        <div style={{ fontSize: '10px', color: '#64748b', marginTop: '2px' }}>
          LTP: ₹{metrics.ltp.toFixed(2)} &bull; Mid: ₹{metrics.mid_price.toFixed(2)}
        </div>
      </div>

      {/* 2. Order Flow Imbalance (OFI 5s / 30s / 2m) */}
      <div className="flow-kpi-card" style={{ padding: '12px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
          <span style={{ fontSize: '11px', color: '#94a3b8', display: 'flex', alignItems: 'center', gap: '4px' }}>
            <Activity size={13} color="#ffb703" />
            ROLLING OFI ACCUMULATION
          </span>
          <span
            style={{
              fontSize: '10px',
              fontWeight: 700,
              color: metrics.ofi_30s >= 0 ? '#00e676' : '#ff1744',
            }}
          >
            {metrics.ofi_30s >= 0 ? `+${metrics.ofi_30s.toLocaleString()}` : metrics.ofi_30s.toLocaleString()}
          </span>
        </div>
        <div style={{ display: 'flex', gap: '8px', fontSize: '11px', marginTop: '6px' }}>
          <div>
            <span style={{ color: '#64748b' }}>5s:</span>{' '}
            <strong style={{ color: metrics.ofi_5s >= 0 ? '#00e676' : '#ff1744' }}>
              {metrics.ofi_5s >= 0 ? `+${metrics.ofi_5s}` : metrics.ofi_5s}
            </strong>
          </div>
          <div>
            <span style={{ color: '#64748b' }}>30s:</span>{' '}
            <strong style={{ color: metrics.ofi_30s >= 0 ? '#00e676' : '#ff1744' }}>
              {metrics.ofi_30s >= 0 ? `+${metrics.ofi_30s}` : metrics.ofi_30s}
            </strong>
          </div>
          <div>
            <span style={{ color: '#64748b' }}>2m:</span>{' '}
            <strong style={{ color: metrics.ofi_2m >= 0 ? '#00e676' : '#ff1744' }}>
              {metrics.ofi_2m >= 0 ? `+${metrics.ofi_2m}` : metrics.ofi_2m}
            </strong>
          </div>
        </div>
      </div>

      {/* 3. CVD & Aggressor Delta */}
      <div className="flow-kpi-card" style={{ padding: '12px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
          <span style={{ fontSize: '11px', color: '#94a3b8', display: 'flex', alignItems: 'center', gap: '4px' }}>
            <BarChart2 size={13} color="#00e676" />
            AGGRESSOR DELTA (CVD)
          </span>
          <span
            style={{
              fontSize: '10px',
              fontWeight: 700,
              color: metrics.cumulative_volume_delta >= 0 ? '#00e676' : '#ff1744',
            }}
          >
            {metrics.cumulative_volume_delta >= 0 ? `+${metrics.cumulative_volume_delta.toLocaleString()}` : metrics.cumulative_volume_delta.toLocaleString()}
          </span>
        </div>
        <div style={{ fontSize: '16px', fontWeight: 700, color: metrics.recent_delta >= 0 ? '#00e676' : '#ff1744', fontFamily: 'monospace' }}>
          {metrics.recent_delta >= 0 ? `+${metrics.recent_delta.toLocaleString()}` : metrics.recent_delta.toLocaleString()}
        </div>
        <div style={{ fontSize: '10px', color: '#64748b', marginTop: '2px' }}>
          Spread: {metrics.spread_ticks} ticks (₹{metrics.spread_abs.toFixed(2)})
        </div>
      </div>

      {/* 4. Depth Imbalance Gauge */}
      <div className="flow-kpi-card" style={{ padding: '12px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
          <span style={{ fontSize: '11px', color: '#94a3b8', display: 'flex', alignItems: 'center', gap: '4px' }}>
            <GitCommit size={13} color="#9d4edd" />
            DEPTH-WEIGHTED IMBALANCE
          </span>
          <span style={{ fontSize: '10px', fontWeight: 700, color: metrics.depth_weighted_imbalance >= 0 ? '#00e676' : '#ff1744' }}>
            {(metrics.depth_weighted_imbalance * 100).toFixed(1)}%
          </span>
        </div>
        <div style={{ fontSize: '14px', fontWeight: 700, color: '#f8fafc' }}>
          {metrics.total_bid_depth_qty.toLocaleString()} Bids / {metrics.total_ask_depth_qty.toLocaleString()} Asks
        </div>
        <div style={{ fontSize: '10px', color: '#64748b', marginTop: '2px' }}>
          Top of book: {(metrics.tob_imbalance * 100).toFixed(1)}%
        </div>
      </div>
    </div>
  );
};

