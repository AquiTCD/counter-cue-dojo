import { useEffect, useState } from 'react';
import type { Summary } from '../core/summary';
import { neutralFloor } from '../core/summary';
import { sf6 } from '../packs/sf6';
import { loadLogs, type AttackControl, type ButtonLayout, type ButtonPosition, type Settings } from '../storage';
import { gradeMarks, percent, verdictLabels } from './text';

const labelOf = (list: { id: string; label: string }[], id: string) => list.find((i) => i.id === id)?.label ?? id;

/** Eases a result stat up from 0 on mount, so the headline numbers land with some weight. */
function useCountUp(target: number | null, durationMs = 700): number | null {
  const [value, setValue] = useState<number | null>(target === null ? null : 0);
  useEffect(() => {
    if (target === null) {
      setValue(null);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs);
      setValue(target * (1 - (1 - t) ** 3)); // ease-out cubic
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, durationMs]);
  return value;
}

export function Title(props: {
  sound: boolean;
  onStart: () => void;
  onQuiz: () => void;
  onHowTo: () => void;
  onToggleSound: () => void;
}) {
  return (
    <div className="screen">
      <h1 className="title">カンキュー道場</h1>
      <p className="lead">見る・判別する・次に活かす</p>
      <button className="button primary large" onClick={props.onStart}>
        稽古を始める
      </button>
      <div className="row">
        <button className="button" onClick={props.onQuiz}>
          座学(クイズ)
        </button>
        <button className="button" onClick={props.onHowTo}>
          遊び方
        </button>
        <button className="button" aria-pressed={props.sound} onClick={props.onToggleSound}>
          音: {props.sound ? 'あり' : 'なし'}
        </button>
      </div>
    </div>
  );
}

export function HowTo({ onClose }: { onClose: () => void }) {
  return (
    <div className="screen howto">
      <h2>遊び方</h2>
      <div className="columns howto-body">
        <section>
          <h3>普段の差し合い(N)</h3>
          <ul>
            <li>◀ / ▶ で間合い調整（▼ 押し中はしゃがみ）</li>
            <li>「飛」は ▼ を押しながら 強（↙ / ↘ でもOK）</li>
            <li>「突」はオーラを見たら 弱</li>
            <li>「振」は空振り後に ◀ で下がってから 強</li>
            <li>何も出ていない時、弱は近距離の速い牽制、強は遅く硬直大だが遠距離まで届く</li>
          </ul>
        </section>
        <section>
          <h3>差し合いに勝ったら「攻」</h3>
          <ul>
            <li>N に勝つ(自弱が届いた時も含む)と「攻」ボタンが光る</li>
            <li>光っている間に押すと読み合いへ。押し逃すと差し合いに戻る</li>
            <li>攻めは自分から取りに行くもの</li>
          </ul>
        </section>
        <section>
          <h3>起・守・当 の読み合い</h3>
          <ul>
            <li>弱 = 打撃、投 = 投げ、◀ = シミー</li>
            <li>相手の反応から癖を見抜き、次の同じ場面に活かす</li>
            <li>シミーは、刺さる根拠がある時だけ読み切りになる</li>
            <li>同じ手を続けると単調になる。投げ続けると相手が対応してくる</li>
          </ul>
        </section>
        <section>
          <h3>入門レベルの補助</h3>
          <ul>
            <li>最初の15秒は差し合いだけで、攻めボタンは光らない</li>
            <li>いま押すべきボタンが光って案内される(画面右上「ヒント」で消せる)</li>
            <li>N を外した時は遅かったのかボタン違いかが表示される</li>
          </ul>
        </section>
      </div>
      <button className="button primary" onClick={onClose}>
        わかった
      </button>
    </div>
  );
}

function Choice<T extends string | number>(props: {
  name: string;
  value: T;
  options: [T, string][];
  onChange: (value: T) => void;
}) {
  return (
    <div className="choice" role="group" aria-label={props.name}>
      <span>{props.name}</span>
      {props.options.map(([value, label]) => (
        <button
          key={value}
          className={value === props.value ? 'button selected' : 'button'}
          aria-pressed={value === props.value}
          onClick={() => props.onChange(value)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

const attackLabels: Record<AttackControl, string> = { light: '弱', heavy: '強', throw: '投', offense: '攻' };
const layoutPositions: ButtonPosition[] = ['tl', 'tr', 'bl', 'br'];

/** A 2x2 preview of the real in-match grid. Tap one corner, then another, to swap what's
 *  assigned there — mirrors a 2-choice-at-a-time edit rather than cycling through all four,
 *  since the player usually knows exactly which two buttons they want to trade. */
function ButtonLayoutEditor({ value, onChange }: { value: ButtonLayout; onChange: (value: ButtonLayout) => void }) {
  const [selected, setSelected] = useState<ButtonPosition | null>(null);
  const tap = (pos: ButtonPosition) => {
    if (selected === null) {
      setSelected(pos);
    } else if (selected === pos) {
      setSelected(null);
    } else {
      onChange({ ...value, [selected]: value[pos], [pos]: value[selected] });
      setSelected(null);
    }
  };
  return (
    <div className="layout-editor" role="group" aria-label="ボタン配置">
      <span>攻撃ボタン配置</span>
      <div className="layout-grid">
        {layoutPositions.map((pos) => (
          <button
            key={pos}
            type="button"
            className={pos === selected ? 'button selected layout-slot' : 'button layout-slot'}
            aria-pressed={pos === selected}
            onClick={() => tap(pos)}
          >
            {attackLabels[value[pos]]}
          </button>
        ))}
      </div>
      <p className="legend">{selected ? '入れ替え先をもう一つタップ' : '2つタップで入れ替え'}</p>
    </div>
  );
}

export function Setup(props: {
  settings: Settings;
  onChange: (settings: Settings) => void;
  onStart: () => void;
  onBack: () => void;
}) {
  const { settings, onChange } = props;
  return (
    <div className="screen setup">
      <h2>稽古の設定</h2>
      <div className="setup-body">
        <div className="setup-choices">
          <Choice
            name="レベル"
            value={settings.levelId}
            options={sf6.levels.map((l) => [l.id, l.id === 'intro' ? l.label : `${l.label}(調整中)`])}
            onChange={(levelId) => onChange({ ...settings, levelId })}
          />
          <Choice
            name="本数"
            value={settings.rounds}
            options={[
              [1, '1戦(お試し)'],
              [2, '2戦'],
              [3, '3戦'],
            ]}
            onChange={(rounds) => onChange({ ...settings, rounds })}
          />
          <Choice
            name="展開"
            value={settings.tempo}
            options={[
              ['slow', '遅い'],
              ['fast', '速い'],
            ]}
            onChange={(tempo) => onChange({ ...settings, tempo })}
          />
          <Choice
            name="移動"
            value={settings.controlScheme}
            options={[
              ['lever', 'レバーレス'],
              ['stick', 'スティック'],
            ]}
            onChange={(controlScheme) => onChange({ ...settings, controlScheme })}
          />
        </div>
        <ButtonLayoutEditor
          value={settings.buttonLayout}
          onChange={(buttonLayout) => onChange({ ...settings, buttonLayout })}
        />
      </div>
      <div className="row">
        <button className="button" onClick={props.onBack}>
          戻る
        </button>
        <button className="button primary large" onClick={props.onStart}>
          始め
        </button>
      </div>
    </div>
  );
}

export function Result(props: {
  summary: Summary;
  previousBest: number | null;
  onAgain: () => void;
  onTitle: () => void;
}) {
  const { summary, previousBest } = props;
  const [copied, setCopied] = useState('');
  const readRate = useCountUp(summary.readRate);
  const neutralRate = useCountUp(summary.neutralRate);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(loadLogs(window.localStorage)));
      setCopied('コピーしました');
    } catch {
      setCopied('コピーできませんでした');
    }
  };

  return (
    <div className="screen result">
      <div className="row totals">
        <span>
          読み率 <strong>{percent(readRate)}</strong>
        </span>
        <span>
          差し合い <strong>{percent(neutralRate)}</strong>
        </span>
        <span>
          {summary.voided
            ? '無効試合'
            : summary.official
              ? `これまでの最高 ${percent(previousBest)}`
              : `参考記録(差し合い ${percent(neutralFloor)} 未満)`}
        </span>
      </div>

      <div className="slot-cards">
        {summary.slots.map((s) => {
          const slot = sf6.slots.find((x) => x.id === s.slotId)!;
          return (
            <div className="slot-card" key={s.slotId}>
              <div className="slot-card-head">
                <span className="seal small" style={{ background: slot.color }}>
                  {slot.kanji}
                </span>
                <strong>{slot.label}</strong>
              </div>
              <dl className="slot-card-stats">
                <div>
                  <dt>相手の癖</dt>
                  <dd>{s.habitIds.map((id) => labelOf(sf6.habits, id)).join(' → ')}</dd>
                </div>
                <div>
                  <dt>最善</dt>
                  <dd>{s.best.map((id) => labelOf(sf6.options, id)).join('・')}</dd>
                </div>
                <div>
                  <dt>読み切り</dt>
                  <dd>{s.firstRead === null ? '―' : `${s.firstRead}回目`}</dd>
                </div>
              </dl>
              <div className="slot-card-history">
                {s.decisions.map((d, i) => (
                  <span key={i} className={`chip ${d.verdict}`} title={verdictLabels[d.verdict]}>
                    {d.option ? labelOf(sf6.options, d.option).slice(0, 1) : '無'}
                    {d.grade ? gradeMarks[d.grade] : ''}
                  </span>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <p className="legend">経過の色: 朱 = 読み切り、藍 = 安全な選択、灰 = その他</p>

      <div className="row">
        <button className="button" onClick={props.onTitle}>
          タイトルへ
        </button>
        <button className="button" onClick={copy}>
          記録をコピー
        </button>
        <button className="button primary" onClick={props.onAgain}>
          もう一度
        </button>
        <span role="status">{copied}</span>
      </div>
    </div>
  );
}
