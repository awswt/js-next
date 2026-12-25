export interface RadarDatum {
  key: string;
  label: string;
  /** 0 到 100 的归一化数值。 */
  value: number;
  /** 可选对比目标值（0 到 100）。 */
  compareValue?: number;
}

export interface RadarChartProps {
  data: readonly RadarDatum[];
  size?: number;
  tone?: 'scroll' | 'stage';
  ariaLabel?: string;
  className?: string;
}

/**
 * 纯 SVG 多维（默认八维）战力罗盘雷达图，无第三方图表库依赖。
 */
export function RadarChart({
  data,
  size = 264,
  tone = 'stage',
  ariaLabel = '八维战力罗盘',
  className = '',
}: RadarChartProps) {
  const count = data.length;
  if (count < 3) return null;

  const cx = size / 2;
  const cy = size / 2;
  const radius = size * 0.31;
  const labelRadius = size * 0.425;

  const pointAt = (index: number, r: number): [number, number] => {
    const angle = (Math.PI * 2 * index) / count - Math.PI / 2;
    return [cx + Math.cos(angle) * r, cy + Math.sin(angle) * r];
  };

  const toPoly = (values: number[]) =>
    values
      .map((val, idx) => {
        const clamped = Math.max(0.18, Math.min(1, val / 100));
        const [x, y] = pointAt(idx, radius * clamped);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

  const ringLevels = [0.25, 0.5, 0.75, 1];
  const hasCompare = data.some((d) => typeof d.compareValue === 'number');
  const isScroll = tone === 'scroll';

  const gridStroke = isScroll ? 'rgba(168,134,72,0.28)' : 'rgba(242,213,143,0.22)';
  const axisStroke = isScroll ? 'rgba(168,134,72,0.22)' : 'rgba(242,213,143,0.16)';
  const labelFill = isScroll ? '#232938' : '#e8d8b0';
  const mainFill = isScroll ? 'rgba(199,70,54,0.22)' : 'rgba(242,213,143,0.26)';
  const mainStroke = isScroll ? '#c74636' : '#f2d58f';
  const compareFill = isScroll ? 'rgba(29,122,110,0.16)' : 'rgba(95,213,188,0.2)';
  const compareStroke = isScroll ? '#1d7a6e' : '#5fd5bc';

  return (
    <svg
      role="img"
      aria-label={ariaLabel}
      viewBox={`0 0 ${size} ${size}`}
      width={size}
      height={size}
      className={`block max-w-full ${className}`}
    >
      {ringLevels.map((lvl) => {
        const pts = data
          .map((_, idx) => {
            const [x, y] = pointAt(idx, radius * lvl);
            return `${x.toFixed(1)},${y.toFixed(1)}`;
          })
          .join(' ');
        return <polygon key={lvl} points={pts} fill="none" stroke={gridStroke} strokeWidth={1} />;
      })}

      {data.map((datum, idx) => {
        const [x, y] = pointAt(idx, radius);
        return (
          <line
            key={`axis-${datum.key}`}
            x1={cx}
            y1={cy}
            x2={x.toFixed(1)}
            y2={y.toFixed(1)}
            stroke={axisStroke}
            strokeWidth={1}
          />
        );
      })}

      {hasCompare ? (
        <polygon
          points={toPoly(data.map((d) => d.compareValue ?? 0))}
          fill={compareFill}
          stroke={compareStroke}
          strokeWidth={1.6}
          strokeDasharray="4 3"
        />
      ) : null}

      <polygon
        points={toPoly(data.map((d) => d.value))}
        fill={mainFill}
        stroke={mainStroke}
        strokeWidth={2}
      />

      {data.map((datum, idx) => {
        const clamped = Math.max(0.18, Math.min(1, datum.value / 100));
        const [vx, vy] = pointAt(idx, radius * clamped);
        const [lx, ly] = pointAt(idx, labelRadius);
        return (
          <g key={`pt-${datum.key}`}>
            <circle cx={vx.toFixed(1)} cy={vy.toFixed(1)} r={3.2} fill={mainStroke} />
            <text
              x={lx.toFixed(1)}
              y={ly.toFixed(1)}
              fill={labelFill}
              fontSize={11}
              fontWeight={600}
              textAnchor="middle"
              dominantBaseline="central"
            >
              {datum.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
