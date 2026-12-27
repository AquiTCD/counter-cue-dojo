import { useState } from 'react';
import { sf6 } from '../packs/sf6';
import {
  conditionKey,
  listConditions,
  loadHistory,
  type DrillEntry,
  type HistoryCondition,
  type MatchEntry,
} from '../storage';
import { play, unlockAudio } from './audio';
import { chartX, chartY, conditionLabel, pickCondition } from './records';
import { percent } from './text';

const width = 520;
const height = 200;
const left = 38;
const right = width - 12;
const top = 12;
const bottom = height - 14;

interface Line {
  id: string;
  label: string;
  values: (number | null)[];
}

const when = (iso: string) =>
  new Date(iso).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

function loadRecords() {
  return listConditions(window.localStorage).map((condition) => {
    const entries = loadHistory(window.localStorage, condition) as (MatchEntry | DrillEntry)[];
    return { condition, entries, lastPlayedAt: entries.at(-1)?.playedAt ?? '' };
  });
}

function linesOf(condition: HistoryCondition, entries: (MatchEntry | DrillEntry)[]): Line[] {
  if (condition.kind === 'match') {
    const runs = entries as MatchEntry[];
    return [
      { id: 'read', label: '読み率', values: runs.map((e) => e.readRate) },
      { id: 'neutral', label: '差し合い', values: runs.map((e) => e.neutralRate) },
    ];
  }
  return [{ id: 'read', label: '正答率', values: (entries as DrillEntry[]).map((e) => e.accuracy) }];
}

function Chart({ lines, selected, onSelect }: { lines: Line[]; selected: number; onSelect: (i: number) => void }) {
  const count = lines[0]!.values.length;
  const x = (i: number) => chartX(i, count, left, right);
  const y = (v: number) => chartY(v, top, bottom);
  const step = count <= 1 ? right - left : (right - left) / (count - 1);
  return (
    <svg className="records-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="成績の推移グラフ">
      {[0, 0.5, 1].map((v) => (
        <g key={v}>
          <line className="records-grid" x1={left} x2={right} y1={y(v)} y2={y(v)} />
          <text className="records-axis" x={left - 6} y={y(v) + 3.5} textAnchor="end">
            {percent(v)}
          </text>
        </g>
      ))}
      <line className="records-cursor" x1={x(selected)} x2={x(selected)} y1={top} y2={bottom} />
      {lines.map((line) => {
        const points = line.values.flatMap((v, i) => (v === null ? [] : [{ i, v }]));
        const last = points.at(-1);
        return (
          <g key={line.id} className={`records-line ${line.id}`}>
            <polyline points={points.map((p) => `${x(p.i)},${y(p.v)}`).join(' ')} />
            {points.map((p) => (
              // Long series would merge into a band of markers, so only the ends and the selection keep one.
              (count <= 30 || p.i === selected || p === last) && (
                <circle key={p.i} cx={x(p.i)} cy={y(p.v)} r={p.i === selected ? 5.5 : 4} />
              )
            ))}
          </g>
        );
      })}
      {Array.from({ length: count }, (_, i) => (
        <rect
          key={i}
          className="records-hit"
          x={x(i) - step / 2}
          y={0}
          width={step}
          height={height}
          onPointerEnter={() => onSelect(i)}
          onPointerDown={() => onSelect(i)}
        />
      ))}
    </svg>
  );
}

export function RecordsScreen({ preferred, onClose }: { preferred?: HistoryCondition; onClose: () => void }) {
  const [records] = useState(loadRecords);
  const [current, setCurrent] = useState(() => pickCondition(records, preferred));
  const [picked, setPicked] = useState<number | null>(null);

  const record = current && records.find((r) => conditionKey(r.condition) === conditionKey(current));
  const lines = record ? linesOf(record.condition, record.entries) : [];
  const selected = record ? Math.min(picked ?? record.entries.length - 1, record.entries.length - 1) : 0;
  const entry = record?.entries[selected];
  const missed = preferred && record && conditionKey(preferred) !== conditionKey(record.condition);

  return (
    <div className="screen arena-backdrop">
      <div className="arcade-panel records-panel">
        <div className="panel-head">
          <h2>成績の推移</h2>
          <span className="panel-en">RECORDS</span>
        </div>

        {record && entry ? (
          <div className="records-body">
            <nav className="records-list" aria-label="記録のある条件">
              {records.map((r) => {
                const label = conditionLabel(r.condition, sf6.version);
                const on = r === record;
                return (
                  <button
                    key={conditionKey(r.condition)}
                    className={`button records-item ${on ? 'selected' : ''}`}
                    aria-pressed={on}
                    onClick={() => {
                      unlockAudio();
                      play('uiClick');
                      setCurrent(r.condition);
                      setPicked(null);
                    }}
                  >
                    <strong>{label.title}</strong>
                    <span>{label.detail}</span>
                  </button>
                );
              })}
            </nav>
            <div className="records-view">
              <div className="records-legend">
                {lines.map((line) => (
                  <span key={line.id}>
                    <i className={`records-key ${line.id}`} aria-hidden="true" />
                    {line.label} <strong>{percent(line.values[selected] ?? null)}</strong>
                  </span>
                ))}
                {record.condition.kind === 'drill' && (
                  <span>
                    平均速度{' '}
                    <strong>
                      {(entry as DrillEntry).avgMs === null ? '―' : `${((entry as DrillEntry).avgMs! / 1000).toFixed(2)}s`}
                    </strong>
                  </span>
                )}
                <span className="records-when">
                  {selected + 1}回目 / {record.entries.length}回・{when(entry.playedAt)}
                </span>
              </div>
              <Chart lines={lines} selected={selected} onSelect={setPicked} />
              <p className="records-note">
                {record.entries.length === 1
                  ? 'まだ1回です。2回目から線でつながります。'
                  : 'グラフをタップすると、その回の数字が見られます。'}
                {missed && ' 今回の条件はまだ記録がないため、別の条件を表示しています。'}
              </p>
            </div>
          </div>
        ) : (
          <div className="records-empty">
            <p>まだ記録がありません。</p>
            <p>公式記録の試合か、用意されたセットのドリルを最後まで終えると、ここに推移が出ます。</p>
          </div>
        )}

        <div className="panel-foot">
          <button
            className="button primary"
            onClick={() => {
              unlockAudio();
              play('uiClick');
              onClose();
            }}
          >
            もどる
          </button>
        </div>
      </div>
    </div>
  );
}
