import { useEffect, useState, useSyncExternalStore } from 'react';
import { presetFor } from '../core/presets';
import type { Summary } from '../core/summary';
import { neutralFloor } from '../core/summary';
import { sf6 } from '../packs/sf6';
import {
  applyPwaUpdate,
  buildStamp,
  checkForPwaUpdate,
  getPwaUpdateStatus,
  subscribePwaUpdate,
  type PwaUpdateStatus,
} from '../pwaUpdate';
import { type Share } from '../share';
import { type AttackControl, type ButtonLayout, type ButtonPosition, type Settings } from '../storage';
import { play, unlockAudio } from './audio';
import { withLevel } from './customRules';
import { InstallButton } from './InstallButton';
import { FeedbackLink, PrLink, useOnline } from './links';
import { habitTrail } from './records';
import { gradeMarks, percent, verdictLabels } from './text';

const labelOf = (list: { id: string; label: string }[], id: string) => list.find((i) => i.id === id)?.label ?? id;

function useCountUp(target: number | null, animate: boolean, withTicks = false): number | null {
  const durationMs = 700;
  const [value, setValue] = useState<number | null>(target === null || !animate ? target : 0);
  useEffect(() => {
    if (target === null || !animate) {
      setValue(target);
      return;
    }
    let frame = 0;
    let lastStep = -1;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs);
      setValue(target * (1 - (1 - t) ** 3));
      if (withTicks && target > 0) {
        const step = Math.min(3, Math.floor(t * 4));
        if (step > lastStep) {
          lastStep = step;
          play('uiClick', { rate: 1.05 + step * 0.06, gain: 0.28 });
        }
      }
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, animate, withTicks]);
  return value;
}

/** Shown beside the version in the title's corner; `idle` shows the version alone. */
const updateStatusLabels: Record<PwaUpdateStatus, string> = {
  idle: '',
  checking: '確認中…',
  downloading: 'DL中…',
  ready: '更新する',
  upToDate: '✓ 最新',
  offline: 'オフライン',
  error: '未接続',
};

export function Title(props: {
  sound: boolean;
  onStart: () => void;
  onDrill: () => void;
  onQuiz: () => void;
  onHowTo: () => void;
  onToggleSound: () => void;
  onAbout: () => void;
  onRecords: () => void;
}) {
  const updateStatus = useSyncExternalStore(subscribePwaUpdate, getPwaUpdateStatus);
  return (
    <div className="screen title-screen">
      <div className="title-utils left">
        <button
          className={`title-util ${updateStatus === 'ready' ? 'ready' : ''}`}
          aria-label={updateStatus === 'ready' ? '新しいバージョンに更新' : `バージョン ${buildStamp}・更新を確認`}
          disabled={updateStatus === 'checking' || updateStatus === 'downloading'}
          onClick={() => {
            unlockAudio();
            play('uiClick');
            if (updateStatus === 'ready') {
              applyPwaUpdate();
            } else {
              void checkForPwaUpdate({ force: true });
            }
          }}
        >
          <span className="title-util-version">ver. {buildStamp}</span>
          <span role="status">{updateStatusLabels[updateStatus]}</span>
          {updateStatus === 'idle' && (
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M20 12a8 8 0 1 1-2.6-5.9M19 3v4h-4" />
            </svg>
          )}
        </button>
      </div>
      <div className="title-utils">
        <button
          className="title-util title-util-sound"
          aria-label="効果音"
          aria-pressed={props.sound}
          onClick={() => {
            const turningOn = !props.sound;
            props.onToggleSound();
            if (turningOn) {
              unlockAudio();
              play('uiClick');
            }
          }}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 9h4l5-4v14l-5-4H4z" />
            <path d={props.sound ? 'M16.5 9a4 4 0 0 1 0 6M19 6.5a7.5 7.5 0 0 1 0 11' : 'M16 9.5l5 5M21 9.5l-5 5'} />
          </svg>
        </button>
        <button
          className="title-util"
          aria-label="このアプリについて"
          onClick={() => {
            unlockAudio();
            play('uiClick');
            props.onAbout();
          }}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <path d="M12 11v6M12 7.5v.01" />
          </svg>
        </button>
      </div>
      <div className="title-beam cyan" aria-hidden="true" />
      <div className="title-beam crimson" aria-hidden="true" />
      <img
        className="title-silhouette title-silhouette-me"
        src={`${import.meta.env.BASE_URL}sprites/ink/stand.png`}
        alt=""
        aria-hidden="true"
      />
      <img
        className="title-silhouette title-silhouette-foe"
        src={`${import.meta.env.BASE_URL}sprites/foe/stand.png`}
        alt=""
        aria-hidden="true"
      />
      <div className="title-scrim" aria-hidden="true" />

      <div className="title-core">
        <div className="title-eyebrow">
          <span className="title-badge">看・究</span>
          <span className="title-badge alt">緩急</span>
          <span className="title-ja-tag">カンキュー道場</span>
        </div>
        <h1 className="title">
          <span className="title-main">COUNTER-CUE</span>
          <span className="title-sub">DOJO</span>
        </h1>
        <div className="title-divider" aria-hidden="true">
          <span className="left" />
          <i />
          <span className="right" />
        </div>
        <p className="lead">見る・判別する・次に活かす</p>
        <nav className="title-menu" aria-label="メインメニュー">
          <div className="title-menu-row">
            <button
              className="button subtle title-menu-item tertiary"
              onClick={() => {
                unlockAudio();
                play('uiClick');
                props.onHowTo();
              }}
            >
              遊び方
            </button>
            <button
              className="button subtle title-menu-item tertiary"
              onClick={() => {
                unlockAudio();
                play('uiClick');
                props.onRecords();
              }}
            >
              成績
            </button>
          </div>
          <button
            className="button subtle title-menu-item"
            onClick={() => {
              unlockAudio();
              play('uiClick');
              props.onQuiz();
            }}
          >
            チュートリアル/座学
          </button>
          <button
            className="button primary large title-menu-item title-cta"
            onClick={() => {
              unlockAudio();
              play('uiConfirm');
              props.onStart();
            }}
          >
            稽古を始める
          </button>
          <button
            className="button subtle title-menu-item"
            onClick={() => {
              unlockAudio();
              play('uiConfirm');
              props.onDrill();
            }}
          >
            打ち込みドリル
          </button>
        </nav>
      </div>
      <FeedbackLink className="title-feedback" />
      <InstallButton />
    </div>
  );
}

export function HowTo({ onClose }: { onClose: () => void }) {
  return (
    <div className="screen arena-backdrop howto">
      <div className="arcade-panel howto-panel">
        <div className="panel-head">
          <h2>遊び方</h2>
          <span className="panel-en">HOW TO PLAY</span>
        </div>
        <div className="howto-body">
          <section className="howto-card">
            <h3>
              普段の差し合い <span className="howto-en">NEUTRAL</span>
            </h3>
            <ul>
              <li>
                <kbd className="keycap">◀</kbd> <kbd className="keycap">▶</kbd> で間合い調整（<kbd className="keycap">▼</kbd> 押し中はしゃがみ）
              </li>
              <li>
                <span className="mini-seal danger">飛</span> は <kbd className="keycap">▼</kbd>＋<kbd className="keycap heavy">強</kbd>（↙ / ↘ もOK）
              </li>
              <li>
                <span className="mini-seal rush">突</span> はオーラを見たら <kbd className="keycap light">弱</kbd>
              </li>
              <li>
                <span className="mini-seal danger">振</span> は空振り後に <kbd className="keycap">◀</kbd> → <kbd className="keycap heavy">強</kbd>
              </li>
              <li>
                平時は <kbd className="keycap light">弱</kbd> が近距離牽制、<kbd className="keycap heavy">強</kbd> は少し遠くまで（どちらも踏み込んで届く距離だけ当たる）
              </li>
            </ul>
          </section>
          <section className="howto-card">
            <h3>勝ったら「追」で読み合いへ（2本ゲージ）</h3>
            <ul>
              <li>
                N勝利（自弱・自強含む）で <kbd className="keycap offense">追</kbd> 発光
              </li>
              <li>自攻撃→追は1消費。N課題返しは無料＆+1、読み切りで+1回復</li>
              <li>0本で自攻撃→追を押すと硬直ペナルティ</li>
            </ul>
          </section>
          <section className="howto-card">
            <h3>
              <span className="mini-seal slot-a">起</span> <span className="mini-seal slot-b">守</span> の読み合い
            </h3>
            <ul>
              <li>
                <kbd className="keycap light">弱</kbd> 重ね　<kbd className="keycap heavy">強</kbd> 遅らせ(中級〜)　<kbd className="keycap throw">投</kbd> 投げ　<kbd className="keycap">◀</kbd> シミー
              </li>
              <li>シミーで投げスカり→<kbd className="keycap heavy">強</kbd>、パリィ空振り→<kbd className="keycap throw">投</kbd>で確反</li>
              <li>
                <span className="mini-seal slot-a">起</span> は倒した起き攻め、<span className="mini-seal slot-b">守</span> はガード後。癖は別々に読む
              </li>
              <li>同じ手を続けると相手が対応してくる</li>
            </ul>
          </section>
          <section className="howto-card">
            <h3>入門レベルの補助</h3>
            <ul>
              <li>決着時に次の最適手ガイドを表示（右上「ヒント」で切替）</li>
              <li>N を外した時は原因と正解ボタンを表示</li>
            </ul>
          </section>
        </div>
        <div className="panel-foot">
          <button
            className="button primary"
            onClick={() => {
              unlockAudio();
              play('uiConfirm');
              onClose();
            }}
          >
            わかった
          </button>
        </div>
      </div>
    </div>
  );
}

export function Choice<T extends string | number>(props: {
  name: string;
  value: T;
  options: [T, string][];
  onChange: (value: T) => void;
}) {
  return (
    <div className="choice" role="group" aria-label={props.name}>
      <span className="choice-label">{props.name}</span>
      <div className="choice-track">
        {props.options.map(([value, label]) => (
          <button
            key={value}
            className={value === props.value ? 'button selected' : 'button'}
            aria-pressed={value === props.value}
            onClick={() => {
              unlockAudio();
              play('uiClick');
              props.onChange(value);
            }}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

const attackMeta: Record<AttackControl, { ja: string; en: string }> = {
  light: { ja: '弱', en: 'LP' },
  heavy: { ja: '強', en: 'HP' },
  throw: { ja: '投', en: 'TH' },
  offense: { ja: '追', en: 'CHASE' },
};
const layoutPositions: ButtonPosition[] = ['tl', 'tr', 'bl', 'br'];

function ButtonLayoutEditor({ value, onChange }: { value: ButtonLayout; onChange: (value: ButtonLayout) => void }) {
  const [selected, setSelected] = useState<ButtonPosition | null>(null);
  const tap = (pos: ButtonPosition) => {
    unlockAudio();
    play('uiClick');
    if (selected === null) setSelected(pos);
    else if (selected === pos) setSelected(null);
    else {
      onChange({ ...value, [selected]: value[pos], [pos]: value[selected] });
      setSelected(null);
    }
  };
  return (
    <div className="layout-editor" role="group" aria-label="ボタン配置">
      <span className="layout-title">ボタン配置</span>
      <div className="layout-cabinet">
        <div className="layout-grid">
          {layoutPositions.map((pos) => {
            const ctrl = value[pos];
            return (
              <button
                key={pos}
                type="button"
                className={`layout-slot layout-cap-${ctrl} ${pos === selected ? 'selected' : ''}`}
                aria-pressed={pos === selected}
                onClick={() => tap(pos)}
              >
                <span className="pad-main">{attackMeta[ctrl].ja}</span>
                <span className="pad-sub">{attackMeta[ctrl].en}</span>
              </button>
            );
          })}
        </div>
      </div>
      <p className="legend">{selected ? '入れ替え先をタップ' : '2つタップで入替'}</p>
    </div>
  );
}

export function Setup(props: {
  settings: Settings;
  onChange: (settings: Settings) => void;
  onStart: () => void;
  onCustom: () => void;
  onBack: () => void;
}) {
  const { settings, onChange } = props;
  const { rounds, tempo } = presetFor(settings.levelId);
  return (
    <div className="screen arena-backdrop setup">
      <div className="arcade-panel setup-panel">
        <div className="panel-head">
          <h2>稽古の設定</h2>
          <span className="panel-en">MATCH SETUP</span>
        </div>
        <div className="setup-body">
          <div className="setup-choices">
            <Choice
              name="レベル"
              value={settings.levelId}
              options={sf6.levels.map((l) => [l.id, l.label])}
              onChange={(levelId) => onChange(withLevel(settings, levelId))}
            />
            <p className="level-assist-note" role="note">
              {settings.levelId === 'intro'
                ? '入門：4手癖・カンペ／敵文字／コーチあり'
                : settings.levelId === 'middle'
                  ? '中級：+パリィ・遅らせ暴れ / カンペOFF・ミス時コーチ'
                  : settings.levelId === 'advanced'
                    ? '上級：+ジャンプ2種 / 敵文字0.5秒遅延・コーチOFF'
                    : '達人：全8手癖 / 敵文字OFF（動きと音のみ）'}
              <br />
              {rounds}本・{tempo === 'slow' ? 'ゆっくり' : '速い'}
            </p>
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
        <div className="panel-foot row">
          <button
            className="button"
            onClick={() => {
              unlockAudio();
              play('uiClick');
              props.onBack();
            }}
          >
            戻る
          </button>
          <button
            className="button"
            onClick={() => {
              unlockAudio();
              play('uiClick');
              props.onCustom();
            }}
          >
            カスタム
          </button>
          <button
            className="button primary large"
            onClick={() => {
              unlockAudio();
              play('uiConfirm');
              props.onStart();
            }}
          >
            始め
          </button>
        </div>
      </div>
    </div>
  );
}

export function Result(props: {
  summary: Summary;
  previousBest: number | null;
  share: Share | null;
  /** A custom match: nothing was recorded, so there is no best, history or share to show. */
  custom: boolean;
  /** Coming back from another screen: show the figures without counting them up again. */
  revisit: boolean;
  onAgain: () => void;
  onTitle: () => void;
  onRecords: () => void;
}) {
  const { summary, previousBest, custom } = props;
  const share = custom ? null : props.share;
  const online = useOnline();
  const readRate = useCountUp(summary.readRate, !props.revisit, true);
  const neutralRate = useCountUp(summary.neutralRate, !props.revisit);

  const statusText = custom
    ? 'カスタム：記録に残りません'
    : summary.voided
      ? '無効試合'
      : summary.official
        ? `自己最高 ${percent(previousBest)}`
        : `参考記録 (差し合い ${percent(neutralFloor)} 未満)`;
  const badgeKind = custom ? 'ref' : summary.voided ? 'void' : summary.official ? 'official' : 'ref';

  const missedSlot = summary.slots.find((s) => s.firstRead === null && s.decisions.length > 0);
  const readSlot = summary.slots.find((s) => s.firstRead !== null);
  const takeaway = missedSlot
    ? `次の課題：「${sf6.slots.find((x) => x.id === missedSlot.slotId)?.label ?? missedSlot.slotId}」の ${missedSlot.habitIds.map((id) => labelOf(sf6.habits, id)).join('→')} には ${missedSlot.best.map((id) => labelOf(sf6.options, id)).join('・')}`
    : readSlot
      ? `今回の学び：「${sf6.slots.find((x) => x.id === readSlot.slotId)?.label ?? readSlot.slotId}」を ${readSlot.firstRead} 回目で読み切り！`
      : '今回の学び：まずは各状況で打撃・投げを振って反応を集めよう';

  return (
    <div className="screen arena-backdrop result">
      <div className="arcade-panel result-panel">
        <div className="result-hero">
          <span className="result-en">試合結果</span>
          <div className="result-stat primary">
            <span className="result-stat-label">読み率</span>
            <strong>{percent(readRate)}</strong>
          </div>
          <div className="result-stat-divider" aria-hidden="true" />
          <div className="result-stat neutral">
            <span className="result-stat-label">差し合い</span>
            <strong>{percent(neutralRate)}</strong>
          </div>
          <div className={`result-badge ${badgeKind}`}>
            {statusText}
          </div>
        </div>

        <div className="slot-cards">
          {summary.slots.map((s) => {
            const slot = sf6.slots.find((x) => x.id === s.slotId)!;
            return (
              <div className="slot-card" key={s.slotId} style={{ '--slot-color': slot.color } as React.CSSProperties}>
                <div className="slot-card-accent" aria-hidden="true" />
                <div className="slot-card-head">
                  <span className="seal small" style={{ background: slot.color }}>
                    {slot.kanji}
                  </span>
                  <strong>{slot.label}</strong>
                </div>
                <dl className="slot-card-stats">
                  <div>
                    <dt>相手の癖</dt>
                    <dd title={s.habitIds.map((id) => labelOf(sf6.habits, id)).join(' → ')}>
                      {habitTrail(s.habitIds)
                        .map((id) => labelOf(sf6.habits, id))
                        .join(' → ')}
                    </dd>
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

        <div className="result-takeaway" role="note">
          {takeaway}
        </div>

        <div className="result-foot">
          <p className="legend">
            判断: <span className="legend-dot read" /> 読み切り <span className="legend-dot safe" /> 安全{' '}
            <span className="legend-dot other" /> その他
          </p>
          <div className="row">
            <button
              className="button"
              onClick={() => {
                unlockAudio();
                play('uiClick');
                props.onTitle();
              }}
            >
              タイトルへ
            </button>
            {!custom && (
              <button
                className="button"
                onClick={() => {
                  unlockAudio();
                  play('uiClick');
                  props.onRecords();
                }}
              >
                推移を見る
              </button>
            )}
            {share && online && (
              <a
                className="button share-button"
                href={share.url}
                target="_blank"
                rel="noopener"
                aria-label="Xでシェア"
                onClick={() => {
                  unlockAudio();
                  play('uiClick');
                }}
              >
                {/* Drawn, not typed: the bundled fonts have no X-logo glyph. */}
                <svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" aria-hidden="true">
                  <path d="M18.9 2H22l-6.8 7.8L23.2 22h-6.3l-4.9-6.4L6.4 22H3.3l7.3-8.3L2.9 2h6.4l4.4 5.9zm-1.1 18h1.7L8.4 3.9H6.5z" />
                </svg>
                シェア
              </a>
            )}
            <button
              className="button primary large"
              onClick={() => {
                unlockAudio();
                play('uiConfirm');
                props.onAgain();
              }}
            >
              もう一度
            </button>
          </div>
        </div>

        <div className="result-links">
          <PrLink />
          <FeedbackLink />
        </div>
      </div>
    </div>
  );
}
