export type Pose = 'stand' | 'jump' | 'down' | 'guard' | 'reel' | 'attack' | 'rush' | 'windup' | 'parry';

// Placeholder silhouettes, facing right. Generated art can replace this component.
const figures: Record<Pose, { path: string; head: [number, number] }> = {
  stand: { path: 'M58 46 L54 80 L36 120 M54 80 L76 120 M56 52 L84 66 L94 46 M56 52 L36 72 L52 80', head: [60, 26] },
  jump: { path: 'M62 46 L52 74 L28 80 L34 102 M52 74 L74 90 L60 110 M60 50 L90 40 M60 50 L34 34', head: [68, 24] },
  down: { path: 'M40 112 L72 110 L96 92 L112 118 M72 110 L108 112 M46 112 L58 122', head: [20, 108] },
  guard: { path: 'M52 50 L50 84 L34 120 M50 84 L70 120 M52 58 L80 72 L78 40 M52 62 L72 84 L86 52', head: [50, 30] },
  reel: { path: 'M46 48 L58 82 L44 120 M58 82 L82 118 M48 54 L22 44 M48 54 L26 80', head: [34, 28] },
  attack: { path: 'M54 46 L52 80 L30 120 M52 80 L80 120 M54 56 L112 54 M54 56 L34 70 L50 74', head: [56, 26] },
  rush: { path: 'M72 52 L48 80 L14 114 M48 80 L76 100 L72 122 M70 56 L104 62 M70 56 L40 50', head: [86, 36] },
  windup: { path: 'M52 46 L54 80 L36 120 M54 80 L74 120 M52 54 L22 40 L18 8 M52 54 L76 72', head: [56, 26] },
  parry: { path: 'M54 46 L52 80 L36 120 M52 80 L74 120 M54 54 L90 58 L92 28 M54 60 L90 72', head: [54, 26] },
};

interface Props {
  pose: Pose;
  color: string;
  x: number;
  facingLeft?: boolean;
}

export function Fighter({ pose, color, x, facingLeft }: Props) {
  const { path, head } = figures[pose];
  return (
    <svg
      className="fighter"
      width="124"
      height="130"
      viewBox="0 0 124 130"
      aria-hidden="true"
      style={{ left: x, transform: facingLeft ? 'scaleX(-1)' : undefined }}
    >
      <g stroke={color} fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d={path} strokeWidth="15" />
        <circle cx={head[0]} cy={head[1]} r="14" fill={color} stroke="none" />
      </g>
    </svg>
  );
}
