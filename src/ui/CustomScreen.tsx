import type { TaskKind } from '../core/neutral';
import { taskKinds } from '../core/neutral';
import { levelFor } from '../core/presets';
import { sf6 } from '../packs/sf6';
import type { Settings } from '../storage';
import { play, unlockAudio } from './audio';
import { blockedReason, rulesOf, withLevel, withRules } from './customRules';
import { Choice } from './screens';

const taskLabels: Record<TaskKind, string> = { jump: '飛び', rush: '突進', whiff: '空振り' };

function Chip({ label, on, onClick }: { label: string; on: boolean; onClick: () => void }) {
  return (
    <button
      className={`drill-habit-chip ${on ? 'active' : ''}`}
      aria-pressed={on}
      onClick={() => {
        unlockAudio();
        play('uiClick');
        onClick();
      }}
    >
      {label}
    </button>
  );
}

const toggle = <T,>(list: readonly T[], item: T): T[] =>
  list.includes(item) ? list.filter((x) => x !== item) : [...list, item];

export function CustomScreen(props: {
  settings: Settings;
  onChange: (settings: Settings) => void;
  onStart: () => void;
  onBack: () => void;
}) {
  const { settings, onChange } = props;
  const rules = rulesOf(settings);
  const blocked = blockedReason(settings);
  const level = levelFor(sf6, { levelId: settings.levelId, custom: rules });
  const baseOptions = sf6.levels.find((l) => l.id === settings.levelId)?.optionIds ?? [];
  const added = level.optionIds.includes('delayed') && !baseOptions.includes('delayed');

  return (
    <div className="screen arena-backdrop custom-screen">
      <div className="arcade-panel custom-panel">
        <div className="panel-head">
          <h2>カスタム稽古</h2>
          <span className="panel-en">CUSTOM MATCH</span>
        </div>

        <div className="custom-body">
          <Choice
            name="土台"
            value={settings.levelId}
            options={sf6.levels.map((l) => [l.id, l.label])}
            onChange={(levelId) => onChange(withLevel(settings, levelId))}
          />
          <div className="custom-pair">
            <Choice
              name="本数"
              value={settings.rounds}
              options={[
                [1, '1本'],
                [2, '2本'],
                [3, '3本'],
              ]}
              onChange={(rounds) => onChange({ ...settings, rounds })}
            />
            <Choice
              name="1本の時間"
              value={rules.roundMs}
              options={[
                [30_000, '30秒'],
                [60_000, '60秒'],
                [90_000, '90秒'],
                [180_000, '180秒'],
              ]}
              onChange={(roundMs) => onChange(withRules(settings, { roundMs }))}
            />
          </div>
          <div className="custom-pair">
            <Choice
              name="展開"
              value={settings.tempo}
              options={[
                ['slow', 'ゆっくり'],
                ['fast', '速い'],
              ]}
              onChange={(tempo) => onChange({ ...settings, tempo })}
            />
            <div className="choice" role="group" aria-label="立ち回り">
              <span className="choice-label">立ち回り</span>
              <div className="custom-chips">
                {taskKinds.map((kind) => (
                  <Chip
                    key={kind}
                    label={taskLabels[kind]}
                    on={rules.taskKinds.includes(kind)}
                    onClick={() => onChange(withRules(settings, { taskKinds: toggle(rules.taskKinds, kind) }))}
                  />
                ))}
              </div>
            </div>
          </div>
          <div className="choice custom-habits" role="group" aria-label="相手の癖">
            <span className="choice-label">相手の癖</span>
            <div className="drill-habit-grid">
              {sf6.habits.map((h) => (
                <Chip
                  key={h.id}
                  label={h.label}
                  on={rules.habits.includes(h.id)}
                  onClick={() => onChange(withRules(settings, { habits: toggle(rules.habits, h.id) }))}
                />
              ))}
            </div>
          </div>
          <p className={blocked ? 'custom-status blocked' : 'custom-status'} role="status">
            {blocked ?? `記録にもシェアにも残らない稽古です${added ? '（遅らせ打撃も使います）' : ''}`}
          </p>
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
            className="button primary large"
            disabled={blocked !== null}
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
