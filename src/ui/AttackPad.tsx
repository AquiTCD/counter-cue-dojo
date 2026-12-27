import type { PointerEvent } from 'react';
import type { Control } from '../input/gate';
import type { AttackControl, ButtonLayout } from '../storage';
import { unlockAudio } from './audio';
import { attackCaps, moveCaps, useShowKeys } from './keyboard';

const positionClass: Record<keyof ButtonLayout, string> = {
  tl: 'pad-tl',
  tr: 'pad-tr',
  bl: 'pad-bl',
  br: 'pad-br',
};

/** Where the pad's state comes from and where its presses go. */
export interface PadInput {
  held: (control: Control) => boolean;
  onPress: (control: Control) => void;
  onRelease: (control: Control) => void;
}

/** What one button currently shows. */
export interface PadFace {
  label: string;
  sub?: string;
  /** Extra state classes, space separated. */
  extra?: string;
}

interface PadButtonProps extends PadInput, PadFace {
  control: Control;
  /** Accessible name. */
  name: string;
  className: string;
  /** The keyboard key for this button; movement buttons know their own. */
  cap?: string;
}

export function PadButton({ control, label, name, className, extra = '', sub, cap, held, onPress, onRelease }: PadButtonProps) {
  const showKeys = useShowKeys();
  const key = cap ?? moveCaps[control];
  return (
    <button
      className={`pad pad-control-${control} ${className} ${extra} ${held(control) ? 'held' : ''}`}
      aria-label={name}
      onPointerDown={(e: PointerEvent<HTMLButtonElement>) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        unlockAudio();
        onPress(control);
      }}
      onPointerUp={() => onRelease(control)}
      onPointerCancel={() => onRelease(control)}
      onLostPointerCapture={() => onRelease(control)}
    >
      <span className="pad-main">{label}</span>
      {sub && <span className="pad-sub">{sub}</span>}
      {showKeys && key && (
        <kbd className="pad-key" aria-hidden="true">
          {key}
        </kbd>
      )}
    </button>
  );
}

const attackButtons: readonly { control: AttackControl; name: string }[] = [
  { control: 'heavy', name: '強攻撃' },
  { control: 'throw', name: '投げ' },
  { control: 'light', name: '弱攻撃' },
  { control: 'offense', name: '追撃' },
];

interface AttackPadProps extends PadInput {
  layout: ButtonLayout;
  faces: Record<AttackControl, PadFace>;
}

/** The four attack buttons, placed according to the player's layout. */
export function AttackPad({ layout, faces, ...input }: AttackPadProps) {
  const classByControl = {} as Record<AttackControl, string>;
  for (const [position, control] of Object.entries(layout) as [keyof ButtonLayout, AttackControl][]) {
    classByControl[control] = positionClass[position];
  }
  const caps = attackCaps(layout);
  return (
    <>
      {attackButtons.map(({ control, name }) => (
        <PadButton
          key={control}
          control={control}
          name={name}
          className={classByControl[control]}
          cap={caps[control]}
          {...faces[control]}
          {...input}
        />
      ))}
    </>
  );
}
