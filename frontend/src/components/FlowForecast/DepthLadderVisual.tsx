import React, { useState } from 'react';
import type { PriceLevel, WallInfo, SweepDetails, TradeLevelPlan } from './types';
import { Layers, Target, Shield } from 'lucide-react';

interface DepthLadderVisualProps {
  bids: PriceLevel[];
  asks: PriceLevel[];
  ltp: number;
  walls: WallInfo[];
  sweeps: {
    BUY: SweepDetails[];
    SELL: SweepDetails[];
  };
  buyPlan?: TradeLevelPlan;
  sellPlan?: TradeLevelPlan;
}

export const DepthLadderVisual: React.FC<DepthLadderVisualProps> = ({
  bids,
  asks,
  ltp,
  walls,
  sweeps,
  buyPlan,
  sellPlan,
}) => {
  const [activeSweepIdx, setActiveSweepIdx] = useState<number>(0); // 0: 1x, 1: 3x, 2: 10x

  const allLevels = [...bids, ...asks];
  const maxQty = Math.max(1, ...allLevels.map((l) => l.quantity));

  const buySweep = sweeps.BUY[activeSweepIdx] || sweeps.BUY[0];
  const sellSweep = sweeps.SELL[activeSweepIdx] || sweeps.SELL[0];

  const isWall = (px: number, side: 'BID' | 'ASK') => {
    return walls.find((w) => w.side === side && Math.abs(w.price - px) < 0.001);
  };

  return (
    <div className="flow-card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
      {/* Header & Sweep Multiplier Selector */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Layers size={16} color="#00e676" />
          <span style={{ fontSize: '13px', fontWeight: 700, color: '#f8fafc', letterSpacing: '0.5px' }}>
            DEPTH HEATMAP &amp; SWEEP SIMULATION
          </span>
        </div>

        {/* Sweep Size Switcher */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span style={{ fontSize: '11px', color: '#94a3b8' }}>Simulate Sweep Q:</span>
          <div style={{ display: 'flex', gap: '4px', background: 'rgba(255,255,255,0.05)', padding: '2px', borderRadius: '4px' }}>
            {['1x (150)', '3x (450)', '10x (1.5K)'].map((label, idx) => (
              <button
                key={label}
                type="button"
                onClick={() => setActiveSweepIdx(idx)}
                style={{
                  background: activeSweepIdx === idx ? '#00e676' : 'transparent',
                  color: activeSweepIdx === idx ? '#000' : '#94a3b8',
                  border: 'none',
                  borderRadius: '3px',
                  padding: '3px 8px',
                  fontSize: '10px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Sweep Path Summary Callouts */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
        <div
          style={{
            background: 'rgba(0, 230, 118, 0.06)',
            border: '1px solid rgba(0, 230, 118, 0.2)',
            borderRadius: '6px',
            padding: '8px 10px',
            fontSize: '11px',
          }}
        >
          <div style={{ color: '#00e676', fontWeight: 600, marginBottom: '2px' }}>
            🛒 Buy Sweep ({buySweep?.target_quantity || 0} Qty)
          </div>
          <div style={{ color: '#cbd5e1' }}>
            Lands at: <strong style={{ color: '#fff' }}>₹{buySweep?.post_sweep_price.toFixed(2)}</strong> &bull; Consumes {buySweep?.levels_consumed} asks ({buySweep?.slippage_ticks} ticks slip)
          </div>
        </div>

        <div
          style={{
            background: 'rgba(255, 23, 68, 0.06)',
            border: '1px solid rgba(255, 23, 68, 0.2)',
            borderRadius: '6px',
            padding: '8px 10px',
            fontSize: '11px',
          }}
        >
          <div style={{ color: '#ff1744', fontWeight: 600, marginBottom: '2px' }}>
            🏷️ Sell Sweep ({sellSweep?.target_quantity || 0} Qty)
          </div>
          <div style={{ color: '#cbd5e1' }}>
            Lands at: <strong style={{ color: '#fff' }}>₹{sellSweep?.post_sweep_price.toFixed(2)}</strong> &bull; Consumes {sellSweep?.levels_consumed} bids ({sellSweep?.slippage_ticks} ticks slip)
          </div>
        </div>
      </div>

      {/* 2-Column Split Depth Ladder (Asks on Right / Top, Bids on Left / Bottom) */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
        {/* BIDS LADDER */}
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: '#00e676', fontWeight: 600, marginBottom: '6px' }}>
            <span>BID ORDERS</span>
            <span>PRICE</span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
            {bids.slice(0, 8).map((b, i) => {
              const pct = Math.min(100, Math.round((b.quantity / maxQty) * 100));
              const wall = isWall(b.price, 'BID');
              const isSweepPost = Math.abs(b.price - (sellSweep?.post_sweep_price || 0)) < 0.001;
              const isBuyEntry = buyPlan && Math.abs(b.price - buyPlan.entry_price) < 0.05;
              const isBuySL = buyPlan && Math.abs(b.price - buyPlan.stop_loss) < 0.05;
              const isSellT1 = sellPlan && Math.abs(b.price - sellPlan.target_1) < 0.05;

              return (
                <div
                  key={`bid-${i}`}
                  style={{
                    position: 'relative',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '3px 6px',
                    borderRadius: '4px',
                    fontSize: '11px',
                    fontFamily: 'monospace',
                    background: 'rgba(255,255,255,0.02)',
                    border: wall ? '1px solid rgba(0, 230, 118, 0.5)' : isSweepPost ? '1px dashed #ff9100' : '1px solid transparent',
                  }}
                >
                  {/* Heatmap Bar */}
                  <div
                    style={{
                      position: 'absolute',
                      right: 0,
                      top: 0,
                      bottom: 0,
                      width: `${pct}%`,
                      background: wall ? 'rgba(0, 230, 118, 0.28)' : 'rgba(0, 230, 118, 0.12)',
                      borderRadius: '4px',
                      pointerEvents: 'none',
                    }}
                  />
                  <div style={{ zIndex: 1, display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <span style={{ color: '#f8fafc', fontWeight: 600 }}>{b.quantity.toLocaleString()}</span>
                    {wall && <span style={{ fontSize: '9px', background: '#00e676', color: '#000', padding: '1px 3px', borderRadius: '2px', fontWeight: 700 }}>WALL</span>}
                    {isBuyEntry && <span style={{ fontSize: '9px', background: '#00e676', color: '#000', padding: '1px 3px', borderRadius: '2px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '2px' }}><Target size={8} /> ENTRY</span>}
                    {isBuySL && <span style={{ fontSize: '9px', background: '#ff1744', color: '#fff', padding: '1px 3px', borderRadius: '2px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '2px' }}><Shield size={8} /> SL</span>}
                    {isSellT1 && <span style={{ fontSize: '9px', background: '#ff9100', color: '#000', padding: '1px 3px', borderRadius: '2px', fontWeight: 700 }}>T1</span>}
                  </div>
                  <span style={{ zIndex: 1, color: '#00e676', fontWeight: 700 }}>₹{b.price.toFixed(2)}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* ASKS LADDER */}
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: '#ff1744', fontWeight: 600, marginBottom: '6px' }}>
            <span>PRICE</span>
            <span>ASK ORDERS</span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
            {asks.slice(0, 8).map((a, i) => {
              const pct = Math.min(100, Math.round((a.quantity / maxQty) * 100));
              const wall = isWall(a.price, 'ASK');
              const isSweepPost = Math.abs(a.price - (buySweep?.post_sweep_price || 0)) < 0.001;
              const isSellEntry = sellPlan && Math.abs(a.price - sellPlan.entry_price) < 0.05;
              const isSellSL = sellPlan && Math.abs(a.price - sellPlan.stop_loss) < 0.05;
              const isBuyT1 = buyPlan && Math.abs(a.price - buyPlan.target_1) < 0.05;

              return (
                <div
                  key={`ask-${i}`}
                  style={{
                    position: 'relative',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '3px 6px',
                    borderRadius: '4px',
                    fontSize: '11px',
                    fontFamily: 'monospace',
                    background: 'rgba(255,255,255,0.02)',
                    border: wall ? '1px solid rgba(255, 23, 68, 0.5)' : isSweepPost ? '1px dashed #00d2ff' : '1px solid transparent',
                  }}
                >
                  {/* Heatmap Bar */}
                  <div
                    style={{
                      position: 'absolute',
                      left: 0,
                      top: 0,
                      bottom: 0,
                      width: `${pct}%`,
                      background: wall ? 'rgba(255, 23, 68, 0.28)' : 'rgba(255, 23, 68, 0.12)',
                      borderRadius: '4px',
                      pointerEvents: 'none',
                    }}
                  />
                  <span style={{ zIndex: 1, color: '#ff1744', fontWeight: 700 }}>₹{a.price.toFixed(2)}</span>
                  <div style={{ zIndex: 1, display: 'flex', alignItems: 'center', gap: '4px' }}>
                    {wall && <span style={{ fontSize: '9px', background: '#ff1744', color: '#fff', padding: '1px 3px', borderRadius: '2px', fontWeight: 700 }}>WALL</span>}
                    {isSellEntry && <span style={{ fontSize: '9px', background: '#ff1744', color: '#fff', padding: '1px 3px', borderRadius: '2px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '2px' }}><Target size={8} /> ENTRY</span>}
                    {isSellSL && <span style={{ fontSize: '9px', background: '#ff5252', color: '#fff', padding: '1px 3px', borderRadius: '2px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '2px' }}><Shield size={8} /> SL</span>}
                    {isBuyT1 && <span style={{ fontSize: '9px', background: '#00e676', color: '#000', padding: '1px 3px', borderRadius: '2px', fontWeight: 700 }}>T1</span>}
                    <span style={{ color: '#f8fafc', fontWeight: 600 }}>{a.quantity.toLocaleString()}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <div style={{ textAlign: 'center', fontSize: '11px', color: '#64748b' }}>
        Current LTP: <strong style={{ color: '#f8fafc' }}>₹{ltp.toFixed(2)}</strong> &bull; Heatmap width scaled to max level depth
      </div>
    </div>
  );
};
