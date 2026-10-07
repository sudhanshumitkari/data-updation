import React from 'react';
import type { TradeLevelPlan } from './types';
import { ArrowUpRight, ArrowDownRight, Wallet } from 'lucide-react';

interface TradePlanCardsProps {
  buyPlan: TradeLevelPlan;
  sellPlan: TradeLevelPlan;
  onTrade?: (direction: 'BUY' | 'SELL', price: number, sl: number, target: number) => void;
  formatINR: (val: number) => string;
}

export const TradePlanCards: React.FC<TradePlanCardsProps> = ({
  buyPlan,
  sellPlan,
  onTrade,
  formatINR,
}) => {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '14px' }}>
      {/* BUY PLAN CARD */}
      <div
        className="flow-card"
        style={{
          borderLeft: '4px solid #00e676',
          padding: '16px',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <div
              style={{
                width: '26px',
                height: '26px',
                borderRadius: '6px',
                background: 'rgba(0, 230, 118, 0.15)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#00e676',
              }}
            >
              <ArrowUpRight size={16} />
            </div>
            <div>
              <div style={{ fontSize: '13px', fontWeight: 700, color: '#f8fafc' }}>LONG / BUY SETUP</div>
              <div style={{ fontSize: '10px', color: '#64748b' }}>Strength: {Math.round(buyPlan.strength_score * 100)}%</div>
            </div>
          </div>

          <div
            style={{
              padding: '3px 8px',
              borderRadius: '4px',
              fontSize: '10px',
              fontWeight: 700,
              background: buyPlan.is_actionable ? 'rgba(0, 230, 118, 0.15)' : 'rgba(255, 183, 3, 0.15)',
              color: buyPlan.is_actionable ? '#00e676' : '#ffb703',
              border: `1px solid ${buyPlan.is_actionable ? 'rgba(0, 230, 118, 0.3)' : 'rgba(255, 183, 3, 0.3)'}`,
            }}
          >
            {buyPlan.is_actionable ? 'ACTIONABLE' : 'NO-TRADE / LOW R:R'}
          </div>
        </div>

        {/* Levels Grid */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px', textAlign: 'center' }}>
          <div style={{ background: 'rgba(255,255,255,0.02)', padding: '6px 4px', borderRadius: '4px' }}>
            <div style={{ fontSize: '10px', color: '#94a3b8' }}>ENTRY</div>
            <div style={{ fontSize: '12px', fontWeight: 700, color: '#f8fafc', marginTop: '2px' }}>{formatINR(buyPlan.entry_price)}</div>
          </div>
          <div style={{ background: 'rgba(255, 23, 68, 0.05)', padding: '6px 4px', borderRadius: '4px' }}>
            <div style={{ fontSize: '10px', color: '#ff5252' }}>SL</div>
            <div style={{ fontSize: '12px', fontWeight: 700, color: '#ff5252', marginTop: '2px' }}>{formatINR(buyPlan.stop_loss)}</div>
          </div>
          <div style={{ background: 'rgba(0, 230, 118, 0.05)', padding: '6px 4px', borderRadius: '4px' }}>
            <div style={{ fontSize: '10px', color: '#00e676' }}>TARGET 1</div>
            <div style={{ fontSize: '12px', fontWeight: 700, color: '#00e676', marginTop: '2px' }}>{formatINR(buyPlan.target_1)}</div>
          </div>
          <div style={{ background: 'rgba(0, 210, 255, 0.05)', padding: '6px 4px', borderRadius: '4px' }}>
            <div style={{ fontSize: '10px', color: '#00d2ff' }}>TARGET 2</div>
            <div style={{ fontSize: '12px', fontWeight: 700, color: '#00d2ff', marginTop: '2px' }}>{formatINR(buyPlan.target_2)}</div>
          </div>
        </div>

        {/* Reason and R:R */}
        <div style={{ fontSize: '11px', color: '#cbd5e1', lineHeight: '1.4' }}>
          💡 <strong>Rationale:</strong> {buyPlan.reason}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11px', color: '#94a3b8', borderTop: '1px solid rgba(255,255,255,0.06)', paddingTop: '8px' }}>
          <span>Risk:Reward: <strong style={{ color: '#f8fafc' }}>1:{buyPlan.risk_reward}</strong></span>
          <span>Est Slippage: <strong style={{ color: '#f8fafc' }}>{buyPlan.estimated_slippage_ticks} ticks</strong></span>

          {onTrade && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              style={{ fontSize: '11px', padding: '3px 10px', background: '#00e676', color: '#000', border: 'none', fontWeight: 700 }}
              onClick={() => onTrade('BUY', buyPlan.entry_price, buyPlan.stop_loss, buyPlan.target_1)}
            >
              <Wallet size={12} />
              <span>Trade Buy</span>
            </button>
          )}
        </div>
      </div>

      {/* SELL PLAN CARD */}
      <div
        className="flow-card"
        style={{
          borderLeft: '4px solid #ff1744',
          padding: '16px',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <div
              style={{
                width: '26px',
                height: '26px',
                borderRadius: '6px',
                background: 'rgba(255, 23, 68, 0.15)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#ff1744',
              }}
            >
              <ArrowDownRight size={16} />
            </div>
            <div>
              <div style={{ fontSize: '13px', fontWeight: 700, color: '#f8fafc' }}>SHORT / SELL SETUP</div>
              <div style={{ fontSize: '10px', color: '#64748b' }}>Strength: {Math.round(sellPlan.strength_score * 100)}%</div>
            </div>
          </div>

          <div
            style={{
              padding: '3px 8px',
              borderRadius: '4px',
              fontSize: '10px',
              fontWeight: 700,
              background: sellPlan.is_actionable ? 'rgba(0, 230, 118, 0.15)' : 'rgba(255, 183, 3, 0.15)',
              color: sellPlan.is_actionable ? '#00e676' : '#ffb703',
              border: `1px solid ${sellPlan.is_actionable ? 'rgba(0, 230, 118, 0.3)' : 'rgba(255, 183, 3, 0.3)'}`,
            }}
          >
            {sellPlan.is_actionable ? 'ACTIONABLE' : 'NO-TRADE / LOW R:R'}
          </div>
        </div>

        {/* Levels Grid */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px', textAlign: 'center' }}>
          <div style={{ background: 'rgba(255,255,255,0.02)', padding: '6px 4px', borderRadius: '4px' }}>
            <div style={{ fontSize: '10px', color: '#94a3b8' }}>ENTRY</div>
            <div style={{ fontSize: '12px', fontWeight: 700, color: '#f8fafc', marginTop: '2px' }}>{formatINR(sellPlan.entry_price)}</div>
          </div>
          <div style={{ background: 'rgba(255, 23, 68, 0.05)', padding: '6px 4px', borderRadius: '4px' }}>
            <div style={{ fontSize: '10px', color: '#ff5252' }}>SL</div>
            <div style={{ fontSize: '12px', fontWeight: 700, color: '#ff5252', marginTop: '2px' }}>{formatINR(sellPlan.stop_loss)}</div>
          </div>
          <div style={{ background: 'rgba(0, 230, 118, 0.05)', padding: '6px 4px', borderRadius: '4px' }}>
            <div style={{ fontSize: '10px', color: '#00e676' }}>TARGET 1</div>
            <div style={{ fontSize: '12px', fontWeight: 700, color: '#00e676', marginTop: '2px' }}>{formatINR(sellPlan.target_1)}</div>
          </div>
          <div style={{ background: 'rgba(0, 210, 255, 0.05)', padding: '6px 4px', borderRadius: '4px' }}>
            <div style={{ fontSize: '10px', color: '#00d2ff' }}>TARGET 2</div>
            <div style={{ fontSize: '12px', fontWeight: 700, color: '#00d2ff', marginTop: '2px' }}>{formatINR(sellPlan.target_2)}</div>
          </div>
        </div>

        {/* Reason and R:R */}
        <div style={{ fontSize: '11px', color: '#cbd5e1', lineHeight: '1.4' }}>
          💡 <strong>Rationale:</strong> {sellPlan.reason}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11px', color: '#94a3b8', borderTop: '1px solid rgba(255,255,255,0.06)', paddingTop: '8px' }}>
          <span>Risk:Reward: <strong style={{ color: '#f8fafc' }}>1:{sellPlan.risk_reward}</strong></span>
          <span>Est Slippage: <strong style={{ color: '#f8fafc' }}>{sellPlan.estimated_slippage_ticks} ticks</strong></span>

          {onTrade && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={{ fontSize: '11px', padding: '3px 10px', background: '#ff1744', color: '#fff', border: 'none', fontWeight: 700 }}
              onClick={() => onTrade('SELL', sellPlan.entry_price, sellPlan.stop_loss, sellPlan.target_1)}
            >
              <Wallet size={12} />
              <span>Trade Sell</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
