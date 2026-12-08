import React from 'react';
import { ManpowerSummaryBucket } from '../types';

interface ManpowerTrendChartProps {
  buckets: ManpowerSummaryBucket[];
}

export const ManpowerTrendChart: React.FC<ManpowerTrendChartProps> = ({ buckets }) => {
  if (buckets.length === 0) return null;

  const width = 720;
  const height = 180;
  const padLeft = 40;
  const padBottom = 26;
  const padTop = 16;
  const padRight = 16;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const maxVal = Math.max(
    1,
    ...buckets.map((b) => Math.max(b.manpower_days_required, b.manpower_days_present)),
  );
  const groupW = plotW / buckets.length;
  const barW = Math.min(22, Math.max(6, groupW * 0.34));

  return (
    <div style={{ overflowX: 'auto' }}>
      <svg viewBox={`0 0 ${width} ${height}`} style={{ width: '100%', maxHeight: 200 }}>
        <line
          x1={padLeft}
          y1={padTop + plotH}
          x2={width - padRight}
          y2={padTop + plotH}
          stroke="#cbd5e1"
          strokeWidth={1}
        />
        {buckets.map((b, idx) => {
          const cx = padLeft + idx * groupW + groupW / 2;
          const reqH = (b.manpower_days_required / maxVal) * plotH;
          const presH = (b.manpower_days_present / maxVal) * plotH;
          return (
            <g key={b.period}>
              <rect
                x={cx - barW - 1}
                y={padTop + plotH - reqH}
                width={barW}
                height={reqH}
                rx={2}
                fill="#cbd5e1"
              >
                <title>{`${b.period} Required: ${b.manpower_days_required}`}</title>
              </rect>
              <rect
                x={cx + 1}
                y={padTop + plotH - presH}
                width={barW}
                height={presH}
                rx={2}
                fill="#2563eb"
              >
                <title>{`${b.period} Present: ${b.manpower_days_present}`}</title>
              </rect>
              <text
                x={cx}
                y={height - 6}
                textAnchor="middle"
                fontSize={10}
                fill="#64748b"
              >
                {b.period.slice(-5)}
              </text>
            </g>
          );
        })}
      </svg>
      <div style={{ display: 'flex', gap: 16, fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: 4 }}>
        <span>
          <span style={{ display: 'inline-block', width: 10, height: 10, background: '#cbd5e1', marginRight: 6 }} />
          Required Manpower-Days
        </span>
        <span>
          <span style={{ display: 'inline-block', width: 10, height: 10, background: '#2563eb', marginRight: 6 }} />
          Present Manpower-Days
        </span>
      </div>
    </div>
  );
};
