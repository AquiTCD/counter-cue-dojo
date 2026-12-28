import type { Control } from '../input/gate';
import type { ButtonLayout, ControlScheme } from '../storage';
import { AttackPad, PadButton, type PadFace, type PadInput } from './AttackPad';
import { VirtualStick } from './VirtualStick';

const moveButtons = [
  { control: 'back', name: '後ろ' },
  { control: 'forward', name: '前' },
  { control: 'up', name: '上' },
  { control: 'down', name: 'しゃがみ' },
] as const;

interface Props {
  scheme: ControlScheme;
  layout: ButtonLayout;
  faces: Record<Control, PadFace>;
  input: PadInput;
  /** Shown as unavailable as a whole. */
  locked?: boolean;
}

/** Everything the player presses: the movement buttons or stick, and the attack buttons. */
export function ControlPad({ scheme, layout, faces, input, locked = false }: Props) {
  return (
    <div className={locked ? 'controls locked' : 'controls'}>
      {scheme === 'stick' ? (
        <VirtualStick
          onPress={input.onPress}
          onRelease={input.onRelease}
          dim={moveButtons.map((b) => b.control).filter((c) => faces[c].extra?.split(' ').includes('dim'))}
        />
      ) : (
        <div className="dpad-cluster">
          {moveButtons.map(({ control, name }) => (
            <PadButton key={control} control={control} name={name} className={`pad-${control}`} {...faces[control]} {...input} />
          ))}
        </div>
      )}
      <AttackPad layout={layout} faces={faces} {...input} />
    </div>
  );
}
