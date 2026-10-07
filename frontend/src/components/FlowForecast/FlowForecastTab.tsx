import React, { useState, useMemo } from 'react';
import type { MarketSnapshot } from '../../types/market';
import { useFlowForecast } from './useFlowForecast';
import { ProbabilityGauge } from './ProbabilityGauge';
import { DepthLadderVisual } from './DepthLadderVisual';
import { MiniCharts } from './MiniCharts';
import { TradePlanCards } from './TradePlanCards';
import {
  Compass,
  AlertTriangle,
  Info,
  CheckCircle2,
  RefreshCw,
} from 'lucide-react';

interface FlowForecastTabProps {
  snapshots: Map<string, MarketSnapshot>;
  apiBase: string;
  onTradeStock?: (instrumentKey: string) => void;
  formatINR: (val: number) => string;
  formatVolume?: (vol: number) => string;
}

export const FlowForecastTab: React.FC<FlowForecastTabProps> = ({
  snapshots,
  apiBase,
  onTradeStock,
  formatINR,
}) => {
  const [selectedKey, setSelectedKey] = useState<string>(() => {
    const first = Array.from(snapshots.keys())[0];
    return first || '';
  });
  const [activeHorizon, setActiveHorizon] = useState<'10s' | '30s' | '1m'>('30s');

  const { forecast, accuracy } = useFlowForecast(selectedKey, snapshots, apiBase);
  const currentSnap = snapshots.get(selectedKey);

  const currentBids = useMemo(() => {
    return (currentSnap?.depth || [])
      .filter((q) => q.bid_price > 0 && q.bid_qty > 0)
      .map((q) => ({ price: q.bid_price, quantity: q.bid_qty }));
  }, [currentSnap?.depth]);

  const currentAsks = useMemo(() => {
    return (currentSnap?.depth || [])
      .filter((q) => q.ask_price > 0 && q.ask_qty > 0)
      .map((q) => ({ price: q.ask_price, quantity: q.ask_qty }));
  }, [currentSnap?.depth]);

  return (
    <div
      className="flow-forecast-page"
      style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        overflowY: 'auto',
        backgroundColor: 'var(--bg-main, #0b0e14)',
        padding: '16px 20px 32px',
        gap: '14px',
      }}
    >
      {/* 1. Header Banner */}
      <div
        className="flow-hero-banner"
        style={{
          background: 'linear-gradient(135deg, rgba(41, 98, 255, 0.12), rgba(0, 210, 255, 0.08))',
          border: '1px solid rgba(0, 210, 255, 0.25)',
          borderRadius: '10px',
          padding: '14px 18px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div
            style={{
              width: '38px',
              height: '38px',
              borderRadius: '8px',
              background: 'linear-gradient(135deg, #00d2ff, #2962ff)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#fff',
              boxShadow: '0 0 15px rgba(0, 210, 255, 0.3)',
            }}
          >
            <Compass size={22} />
          </div>
          <div>
            <div style={{ fontSize: '17px', fontWeight: 700, color: '#f8fafc', letterSpacing: '0.4px' }}>
              Flow Forecast Terminal
            </div>
            <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '2px' }}>
              Microsecond book-walk simulation, rolling OFI, wall absorption &amp; probabilistic trade levels
            </div>
          </div>
        </div>

        {/* Right side: Symbol selector & Recent Accuracy Badge */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          {accuracy && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                background: 'rgba(0, 230, 118, 0.12)',
                border: '1px solid rgba(0, 230, 118, 0.3)',
                padding: '4px 10px',
                borderRadius: '6px',
                fontSize: '11px',
                color: '#00e676',
              }}
              title="Verified hit rate of directional predictions against realized price moves"
            >
              <CheckCircle2 size={13} />
              <span>Recent Accuracy: <strong>{accuracy.hit_rate_pct}%</strong> ({accuracy.sample_size} evals)</span>
            </div>
          )}

          <div style={{ position: 'relative' }}>
            <select
              value={selectedKey}
              onChange={(e) => setSelectedKey(e.target.value)}
              style={{
                background: '#141c28',
                border: '1px solid rgba(0, 210, 255, 0.35)',
                color: '#00d2ff',
                borderRadius: '6px',
                padding: '6px 12px',
                fontSize: '12px',
                fontWeight: 600,
                outline: 'none',
                cursor: 'pointer',
              }}
            >
              {Array.from(snapshots.values()).slice(0, 150).map((s) => (
                <option key={s.instrument_key} value={s.instrument_key} style={{ background: '#131722', color: '#fff' }}>
                  {s.symbol} &bull; ₹{s.ltp.toFixed(2)}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* 2. Warning Banners */}
      {forecast?.is_stale && (
        <div
          style={{
            background: 'rgba(255, 183, 3, 0.12)',
            border: '1px solid rgba(255, 183, 3, 0.35)',
            borderRadius: '6px',
            padding: '8px 12px',
            fontSize: '12px',
            color: '#ffb703',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <AlertTriangle size={15} />
          <span>Warning: Feed has not received new depth ticks recently. Confidence scores have been penalized.</span>
        </div>
      )}

      {forecast?.is_thin_book && (
        <div
          style={{
            background: 'rgba(255, 112, 67, 0.12)',
            border: '1px solid rgba(255, 112, 67, 0.35)',
            borderRadius: '6px',
            padding: '8px 12px',
            fontSize: '12px',
            color: '#ff7043',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <Info size={15} />
          <span>Thin Book Alert: Resting depth liquidity is below institutional thresholds. Expect higher slippage.</span>
        </div>
      )}

      {/* 3. Main Content */}
      {forecast ? (
        <>
          <ProbabilityGauge
            forecasts={forecast.forecasts}
            activeHorizon={activeHorizon}
            onSelectHorizon={setActiveHorizon}
            confidence={forecast.confidence}
          />

          <MiniCharts metrics={forecast.metrics} />

          <DepthLadderVisual
            bids={currentBids}
            asks={currentAsks}
            ltp={forecast.ltp}
            walls={forecast.walls}
            sweeps={forecast.sweeps}
            buyPlan={forecast.buy_plan}
            sellPlan={forecast.sell_plan}
          />

          <TradePlanCards
            buyPlan={forecast.buy_plan}
            sellPlan={forecast.sell_plan}
            onTrade={() => {
              if (onTradeStock && selectedKey) {
                onTradeStock(selectedKey);
              }
            }}
            formatINR={formatINR}
          />
        </>
      ) : (
        <div
          style={{
            textAlign: 'center',
            padding: '48px 16px',
            color: '#64748b',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '10px',
          }}
        >
          <RefreshCw size={24} className="spin" />
          <span>Loading real-time order-book data for {currentSnap?.symbol || 'instrument'}...</span>
        </div>
      )}

      {/* 4. Disclaimer */}
      <div
        style={{
          marginTop: '12px',
          padding: '10px 14px',
          background: 'rgba(255,255,255,0.02)',
          border: '1px solid rgba(255,255,255,0.05)',
          borderRadius: '6px',
          fontSize: '11px',
          color: '#64748b',
          textAlign: 'center',
        }}
      >
        ⚠️ <strong>Disclaimer:</strong> Probabilistic estimate from order-book data; not financial advice. Past hit rate and simulated book walks do not guarantee market execution.
      </div>
    </div>
  );
};

