import type { Verdict } from '../core/judge';
import type { CutInKind } from '../core/match';
import type { Grade } from '../core/types';
import { play, type Sound } from './audio';

export const gradeCueDelaySec = 0.16;

const gradeSoundMap: Record<Grade, Sound> = {
  big: 'readSuccess',
  gain: 'gradeGain',
  none: 'gradeNone',
  loss: 'readFail',
};

function resolveEffectiveGrade(verdict: Verdict | null, grade: Grade | null): Grade {
  if (verdict === 'timeout') return 'loss';
  if (grade) return grade;
  if (verdict === 'miss') return 'loss';
  if (verdict === 'read') return 'big';
  if (verdict === 'safe') return 'gain';
  return 'none';
}

export type HitStopTarget = 'me' | 'foe' | 'both';

export interface ScheduledSound {
  sound: Sound;
  delaySec?: number;
  rate?: number;
  gain?: number;
  maxDurationSec?: number;
}

export interface JuiceBurst {
  trauma: number;
  stopMs: number;
  stopTarget: HitStopTarget;
  flashColor?: number;
  flashAlpha?: number;
  issen?: boolean;
}

export interface ObservationFeedback {
  sounds: ScheduledSound[];
  juice: JuiceBurst;
}

export function streakPitch(streak: number): number {
  return 1 + Math.min(Math.max(0, streak - 1), 6) * 0.035;
}

export function playScheduled(list: ScheduledSound[]): void {
  for (const item of list) {
    play(item.sound, {
      delaySec: item.delaySec,
      rate: item.rate,
      gain: item.gain,
      maxDurationSec: item.maxDurationSec,
    });
  }
}

export function comboCutInSounds(kind: CutInKind): ScheduledSound[] {
  if (kind === 'antiairDash') {
    return [
      { sound: 'taiko', gain: 0.78 },
      { sound: 'jumpWhoosh', delaySec: 0.06, rate: 1.25, gain: 0.72 },
    ];
  }
  if (kind === 'guardString') {
    return [
      { sound: 'taiko', gain: 0.72 },
      { sound: 'soft', delaySec: 0.11, rate: 1.15, gain: 0.95 },
      { sound: 'soft', delaySec: 0.27, rate: 0.96, gain: 1.0 },
      { sound: 'soft', delaySec: 0.45, rate: 0.82, gain: 1.1 },
      { sound: 'tech', delaySec: 0.45, rate: 0.76, gain: 0.45 },
    ];
  }
  return [
    { sound: 'taiko' },
    { sound: 'poke', delaySec: 0.11, rate: 1.04 },
    { sound: 'hit', delaySec: 0.26, rate: 1.08 },
    { sound: 'throwSlam', delaySec: 0.45 },
    { sound: 'bright', delaySec: 0.45, gain: 0.6 },
  ];
}

export function observationFeedback(
  observation: string,
  verdict: Verdict | null,
  grade: Grade | null = null,
): ObservationFeedback {
  const isRead = verdict === 'read';
  let result: ObservationFeedback;

  switch (observation) {
    case 'blocked':
      result = {
        sounds: [{ sound: 'soft' }],
        juice: { trauma: 0.28, stopMs: 44, stopTarget: 'foe', flashColor: 0x4584c4, flashAlpha: 0.12 },
      };
      break;
    case 'guarding':
      result = {
        sounds: [{ sound: 'soft', gain: 0.65 }],
        juice: { trauma: 0.14, stopMs: 0, stopTarget: 'foe' },
      };
      break;
    case 'thrown':
      result = {
        sounds: [
          { sound: 'tech', gain: 0.55 },
          { sound: 'throwSlam', delaySec: 0.34 },
        ],
        juice: { trauma: 0.62, stopMs: 68, stopTarget: 'foe', flashColor: 0xc94f8a, flashAlpha: 0.2 },
      };
      break;
    case 'teched':
      result = {
        sounds: [{ sound: 'tech' }],
        juice: { trauma: 0.48, stopMs: 55, stopTarget: 'both', flashColor: 0x5ea8e6, flashAlpha: 0.22 },
      };
      break;
    case 'techWhiff':
      result = {
        sounds: isRead
          ? [
              { sound: 'whiffSwing', delaySec: 0.04 },
              { sound: 'hit', delaySec: 0.44 },
              { sound: 'read', delaySec: 0.48 },
            ]
          : [{ sound: 'whiffSwing', delaySec: 0.04 }],
        juice: {
          trauma: isRead ? 0.95 : 0.3,
          stopMs: isRead ? 115 : 0,
          stopTarget: 'foe',
          flashColor: 0xf0be4c,
          flashAlpha: isRead ? 0.42 : 0.12,
          issen: isRead,
        },
      };
      break;
    case 'counterHit':
      result = {
        sounds: isRead ? [{ sound: 'bright' }, { sound: 'read', delaySec: 0.05 }] : [{ sound: 'bright' }],
        juice: {
          trauma: isRead ? 0.95 : 0.62,
          stopMs: isRead ? 115 : 75,
          stopTarget: 'foe',
          flashColor: 0xf0be4c,
          flashAlpha: isRead ? 0.42 : 0.24,
          issen: isRead,
        },
      };
      break;
    case 'gotHit':
      result = {
        sounds: [{ sound: 'damage' }],
        juice: { trauma: 0.48, stopMs: 62, stopTarget: 'me', flashColor: 0xd92b1e, flashAlpha: 0.28 },
      };
      break;
    case 'jabHit':
      // Shimmy vs fast mash: player steps back and blocks the jab (no flesh damage!).
      result = {
        sounds: [{ sound: 'soft', rate: 1.08, gain: 0.95 }],
        juice: { trauma: 0.24, stopMs: 44, stopTarget: 'me', flashColor: 0x4584c4, flashAlpha: 0.14 },
      };
      break;
    case 'lateJab':
      result = {
        sounds: [{ sound: 'bad' }],
        juice: { trauma: 0.18, stopMs: 0, stopTarget: 'foe' },
      };
      break;
    case 'reversal':
      result = {
        sounds: [{ sound: 'reversal' }, { sound: 'damage', delaySec: 0.14 }],
        juice: { trauma: 0.85, stopMs: 92, stopTarget: 'me', flashColor: 0xff5a1a, flashAlpha: 0.36, issen: true },
      };
      break;
    case 'reversalWhiff':
      result = {
        sounds: isRead
          ? [{ sound: 'reversal', gain: 0.78 }, { sound: 'read', delaySec: 0.28 }]
          : [{ sound: 'reversal', gain: 0.78 }],
        juice: {
          trauma: isRead ? 0.82 : 0.42,
          stopMs: isRead ? 85 : 0,
          stopTarget: 'foe',
          flashColor: 0xf0be4c,
          flashAlpha: isRead ? 0.34 : 0.14,
          issen: isRead,
        },
      };
      break;
    case 'jumpCaught':
      result = {
        sounds: isRead ? [{ sound: 'antiair' }, { sound: 'read', delaySec: 0.05 }] : [{ sound: 'antiair' }],
        juice: {
          trauma: isRead ? 0.92 : 0.6,
          stopMs: isRead ? 105 : 72,
          stopTarget: 'foe',
          flashColor: 0x5ea8e6,
          flashAlpha: 0.3,
          issen: isRead,
        },
      };
      break;
    case 'jumped':
      result = {
        sounds: [{ sound: 'jumpWhoosh' }, { sound: 'whiffSwing', delaySec: 0.1 }],
        juice: { trauma: 0.26, stopMs: 0, stopTarget: 'me' },
      };
      break;
    case 'jumpedAway':
      result = {
        sounds: [{ sound: 'jumpWhoosh' }],
        juice: { trauma: 0.16, stopMs: 0, stopTarget: 'foe' },
      };
      break;
    case 'throwJumped':
      result = {
        sounds: [{ sound: 'jumpWhoosh' }, { sound: 'bad', delaySec: 0.08 }],
        juice: { trauma: 0.28, stopMs: 0, stopTarget: 'me' },
      };
      break;
    case 'parried':
      result = {
        sounds: [{ sound: 'parry' }],
        juice: { trauma: 0.7, stopMs: 90, stopTarget: 'me', flashColor: 0xd8f0ff, flashAlpha: 0.34 },
      };
      break;
    case 'parryThrown':
      result = {
        sounds: isRead
          ? [
              { sound: 'shatter', delaySec: 0.16 },
              { sound: 'read', delaySec: 0.22 },
              { sound: 'throwSlam', delaySec: 0.44 },
            ]
          : [
              { sound: 'shatter', delaySec: 0.16 },
              { sound: 'throwSlam', delaySec: 0.44 },
            ],
        juice: { trauma: 0.92, stopMs: 110, stopTarget: 'foe', flashColor: 0xf0be4c, flashAlpha: 0.4, issen: true },
      };
      break;
    case 'parryWhiff':
      result = {
        sounds: isRead
          ? [
              { sound: 'parry', gain: 0.55, rate: 0.85 },
              { sound: 'read', delaySec: 0.25 },
              { sound: 'bad', delaySec: 0.3 },
            ]
          : [
              { sound: 'parry', gain: 0.55, rate: 0.85 },
              { sound: 'bad', delaySec: 0.3 },
            ],
        juice: {
          trauma: isRead ? 0.76 : 0.3,
          stopMs: isRead ? 75 : 0,
          stopTarget: 'foe',
          flashColor: 0xf0be4c,
          flashAlpha: isRead ? 0.3 : 0.1,
        },
      };
      break;
    default:
      result = {
        sounds: [{ sound: isRead ? 'read' : verdict === 'miss' || verdict === 'timeout' ? 'bad' : 'hit' }],
        juice: { trauma: isRead ? 0.85 : 0.35, stopMs: isRead ? 95 : 0, stopTarget: 'foe', issen: isRead },
      };
      break;
  }

  const effectiveGrade = resolveEffectiveGrade(verdict, grade);
  const gradeCueSound = gradeSoundMap[effectiveGrade];
  const sounds = [...result.sounds.filter((s) => s.sound !== 'readSuccess' && s.sound !== 'readFail' && s.sound !== 'gradeGain' && s.sound !== 'gradeNone')];
  sounds.push({ sound: gradeCueSound, delaySec: gradeCueDelaySec });

  // Ensure any decisive read verdict always carries the read chime, Issen flash, and weighty hit-stop.
  if (isRead) {
    if (!sounds.some((s) => s.sound === 'read')) sounds.push({ sound: 'read', delaySec: 0.08 });
    return {
      sounds,
      juice: {
        ...result.juice,
        stopMs: Math.max(105, result.juice.stopMs),
        flashColor: 0xf0be4c,
        flashAlpha: Math.max(0.32, result.juice.flashAlpha ?? 0),
        issen: true,
      },
    };
  }

  // Ensure bad/missed/loss outcomes always carry a crimson warning flash.
  if (effectiveGrade === 'loss') {
    return {
      sounds,
      juice: {
        ...result.juice,
        flashColor: 0xd92b1e,
        flashAlpha: Math.max(0.24, result.juice.flashAlpha ?? 0),
      },
    };
  }

  return {
    sounds,
    juice: result.juice,
  };
}

/**
 * Audio/juice feedback for the `result` phase immediately after `shimmyConfirm`.
 * Never replays bait SFX (`reversal`, `whiffSwing`, `parry`) since they already fired during `shimmyConfirm`.
 */
export function shimmyOutcomeFeedback(
  observation: string,
  confirmed: boolean,
  _verdict: Verdict | null,
  grade: Grade | null = null,
): ObservationFeedback {
  if (!confirmed) {
    return {
      sounds: [{ sound: 'readFail', delaySec: gradeCueDelaySec }],
      juice: { trauma: 0.28, stopMs: 0, stopTarget: 'me', flashColor: 0xd92b1e, flashAlpha: 0.2 },
    };
  }
  const effectiveGrade: Grade = grade ?? (observation === 'parryWhiff' ? 'gain' : 'big');
  const gradeCue: ScheduledSound = { sound: gradeSoundMap[effectiveGrade], delaySec: gradeCueDelaySec };
  if (observation === 'parryWhiff') {
    return {
      sounds: [
        { sound: 'shatter' },
        gradeCue,
        { sound: 'read', delaySec: 0.08 },
        { sound: 'throwSlam', delaySec: 0.34 },
      ],
      juice: { trauma: 0.92, stopMs: 110, stopTarget: 'foe', flashColor: 0xf0be4c, flashAlpha: 0.4, issen: true },
    };
  }
  return {
    sounds: [
      { sound: 'hit' },
      gradeCue,
      { sound: 'read', delaySec: 0.08 },
    ],
    juice: { trauma: 0.95, stopMs: 115, stopTarget: 'foe', flashColor: 0xf0be4c, flashAlpha: 0.42, issen: true },
  };
}
