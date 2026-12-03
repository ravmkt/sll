import type { WheelStyle } from './templates';

interface Props {
  labels: string[];
  style: WheelStyle;
  size?: number;
  rotation?: number;
  spinning?: boolean;
}

export function WheelPreview({ labels, style, size = 260, rotation = 0, spinning = false }: Props) {
  const n = Math.max(labels.length, 1);
  const c = size / 2;
  const r = c - 10;
  const step = (2 * Math.PI) / n;
  const pt = (a: number, rad: number): [number, number] => [c + rad * Math.cos(a), c + rad * Math.sin(a)];

  return (
    <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} role="img" aria-label="Roleta">
      <g
        style={{
          transformOrigin: `${c}px ${c}px`,
          transform: `rotate(${rotation}deg)`,
          transition: spinning ? 'transform 5s cubic-bezier(0.17,0.67,0.12,0.99)' : 'none',
        }}
      >
        {labels.map((label, i) => {
          const a0 = -Math.PI / 2 + i * step;
          const a1 = a0 + step;
          const [x0, y0] = pt(a0, r);
          const [x1, y1] = pt(a1, r);
          const mid = a0 + step / 2;
          const [tx, ty] = pt(mid, r * 0.9);
          const text = label.length > 16 ? `${label.slice(0, 15)}…` : label;
          return (
            <g key={i}>
              <path
                d={`M ${c} ${c} L ${x0} ${y0} A ${r} ${r} 0 ${step > Math.PI ? 1 : 0} 1 ${x1} ${y1} Z`}
                fill={style.palette[i % style.palette.length]}
                stroke={style.border}
                strokeWidth={1}
              />
              <text
                x={tx} y={ty}
                transform={`rotate(${(mid * 180) / Math.PI} ${tx} ${ty})`}
                textAnchor="end" dominantBaseline="central"
                fontSize={12} fontWeight={600} fill={style.label_color}
              >
                {text}
              </text>
            </g>
          );
        })}
      </g>
      <circle cx={c} cy={c} r={r} fill="none" stroke={style.border} strokeWidth={4} />
      <circle cx={c} cy={c} r={14} fill={style.border} />
      <polygon points={`${c - 11},2 ${c + 11},2 ${c},24`} fill={style.pointer} stroke={style.border} strokeWidth={1} />
    </svg>
  );
}