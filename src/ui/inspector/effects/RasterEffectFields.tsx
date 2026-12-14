import { HexColorRow } from '../../InspectorControls';
import { Checkbox, Select } from '../../controls';
import type {
  ColorAdjustEffect,
  DropShadowEffect,
  DuotoneEffect,
  FeatherEffect,
  GrainEffect,
  InnerGlowEffect,
  MotionBlurEffect,
  OuterGlowEffect,
  PosterizeEffect,
} from '../../../core/types';
import { BLUR_PRESETS, type EffectFieldCallbacks } from './effectTargets';
import { LiveSliderRow } from './LiveSliderRow';

export function BlurEffectFields({
  blur,
  callbacks,
}: {
  blur: number;
  callbacks: EffectFieldCallbacks;
}) {
  return (
    <>
      <LiveSliderRow
        label="Радиус"
        value={blur}
        min={0.5}
        max={150}
        step={0.5}
        unit=" px"
        onChangeStart={callbacks.onBeginDrag}
        onChange={(val) => callbacks.onLiveChange({ blur: val })}
        onChangeEnd={callbacks.onEndDrag}
      />
      <div className="grid grid-cols-4 gap-1">
        {BLUR_PRESETS.map((preset) => (
          <button
            key={preset}
            type="button"
            onClick={() => callbacks.onCommit({ blur: preset })}
            className={`h-6 rounded-lg border font-display text-[10px] transition-colors ${
              Math.abs(blur - preset) < 0.25
                ? 'border-paper-accent bg-paper-accent/15 text-paper-ink'
                : 'border-paper-border bg-paper-panel text-paper-muted hover:bg-paper-hover hover:text-paper-ink'
            }`}
          >
            {preset} px
          </button>
        ))}
      </div>
    </>
  );
}

export function MotionBlurEffectFields({
  motionBlur,
  callbacks,
}: {
  motionBlur: MotionBlurEffect;
  callbacks: EffectFieldCallbacks;
}) {
  return (
    <>
      <LiveSliderRow
        label="Сила"
        value={motionBlur.amount}
        min={1}
        max={100}
        unit=" px"
        onChangeStart={callbacks.onBeginDrag}
        onChange={(amount) =>
          callbacks.onLiveChange({ motionBlur: { ...motionBlur, amount } })
        }
        onChangeEnd={callbacks.onEndDrag}
      />
      <LiveSliderRow
        label="Угол"
        value={motionBlur.angle}
        min={0}
        max={360}
        unit="°"
        onChangeStart={callbacks.onBeginDrag}
        onChange={(angle) =>
          callbacks.onLiveChange({ motionBlur: { ...motionBlur, angle } })
        }
        onChangeEnd={callbacks.onEndDrag}
      />
    </>
  );
}

export function ShadowEffectFields({
  shadow,
  onCommit,
  onBeginDrag,
  onLiveChange,
  onEndDrag,
}: {
  shadow: DropShadowEffect;
  onCommit: (next: DropShadowEffect) => void;
  onBeginDrag: () => void;
  onLiveChange: (next: DropShadowEffect) => void;
  onEndDrag: () => void;
}) {
  return (
    <>
      <div className="flex flex-col gap-1">
        <span className="text-[11px] text-paper-muted">Цвет тени</span>
        <HexColorRow
          value={shadow.color}
          onChange={(color) => onCommit({ ...shadow, color })}
        />
      </div>
      <LiveSliderRow
        label="Непрозрачность"
        value={Math.round(shadow.opacity * 100)}
        min={0}
        max={100}
        unit="%"
        onChangeStart={onBeginDrag}
        onChange={(v) => onLiveChange({ ...shadow, opacity: v / 100 })}
        onChangeEnd={onEndDrag}
      />
      <LiveSliderRow
        label="Смещение X"
        value={shadow.offsetX}
        min={-60}
        max={60}
        unit=" px"
        onChangeStart={onBeginDrag}
        onChange={(offsetX) => onLiveChange({ ...shadow, offsetX })}
        onChangeEnd={onEndDrag}
      />
      <LiveSliderRow
        label="Смещение Y"
        value={shadow.offsetY}
        min={-60}
        max={60}
        unit=" px"
        onChangeStart={onBeginDrag}
        onChange={(offsetY) => onLiveChange({ ...shadow, offsetY })}
        onChangeEnd={onEndDrag}
      />
      <LiveSliderRow
        label="Размытие"
        value={shadow.blur}
        min={0}
        max={50}
        unit=" px"
        onChangeStart={onBeginDrag}
        onChange={(blur) => onLiveChange({ ...shadow, blur })}
        onChangeEnd={onEndDrag}
      />
    </>
  );
}

export function OuterGlowEffectFields({
  outerGlow,
  callbacks,
}: {
  outerGlow: OuterGlowEffect;
  callbacks: EffectFieldCallbacks;
}) {
  return (
    <>
      <div className="flex flex-col gap-1">
        <span className="text-[11px] text-paper-muted">Цвет свечения</span>
        <HexColorRow
          value={outerGlow.color}
          onChange={(color) => callbacks.onCommit({ outerGlow: { ...outerGlow, color } })}
        />
      </div>
      <LiveSliderRow
        label="Непрозрачность"
        value={Math.round(outerGlow.opacity * 100)}
        min={0}
        max={100}
        unit="%"
        onChangeStart={callbacks.onBeginDrag}
        onChange={(v) =>
          callbacks.onLiveChange({ outerGlow: { ...outerGlow, opacity: v / 100 } })
        }
        onChangeEnd={callbacks.onEndDrag}
      />
      <LiveSliderRow
        label="Радиус"
        value={outerGlow.blur}
        min={0}
        max={50}
        unit=" px"
        onChangeStart={callbacks.onBeginDrag}
        onChange={(blur) =>
          callbacks.onLiveChange({ outerGlow: { ...outerGlow, blur } })
        }
        onChangeEnd={callbacks.onEndDrag}
      />
    </>
  );
}

export function ColorAdjustEffectFields({
  colorAdjust,
  callbacks,
}: {
  colorAdjust: ColorAdjustEffect;
  callbacks: EffectFieldCallbacks;
}) {
  return (
    <>
      <LiveSliderRow
        label="Яркость"
        value={colorAdjust.brightness}
        min={-100}
        max={100}
        unit="%"
        onChangeStart={callbacks.onBeginDrag}
        onChange={(brightness) =>
          callbacks.onLiveChange({ colorAdjust: { ...colorAdjust, brightness } })
        }
        onChangeEnd={callbacks.onEndDrag}
      />
      <LiveSliderRow
        label="Контраст"
        value={colorAdjust.contrast}
        min={-100}
        max={100}
        unit="%"
        onChangeStart={callbacks.onBeginDrag}
        onChange={(contrast) =>
          callbacks.onLiveChange({ colorAdjust: { ...colorAdjust, contrast } })
        }
        onChangeEnd={callbacks.onEndDrag}
      />
      <LiveSliderRow
        label="Насыщенность"
        value={colorAdjust.saturate}
        min={-100}
        max={100}
        unit="%"
        onChangeStart={callbacks.onBeginDrag}
        onChange={(saturate) =>
          callbacks.onLiveChange({ colorAdjust: { ...colorAdjust, saturate } })
        }
        onChangeEnd={callbacks.onEndDrag}
      />
      <LiveSliderRow
        label="Оттенок"
        value={colorAdjust.hue}
        min={-180}
        max={180}
        unit="°"
        onChangeStart={callbacks.onBeginDrag}
        onChange={(hue) =>
          callbacks.onLiveChange({ colorAdjust: { ...colorAdjust, hue } })
        }
        onChangeEnd={callbacks.onEndDrag}
      />
    </>
  );
}

export function InnerGlowEffectFields({
  innerGlow,
  callbacks,
}: {
  innerGlow: InnerGlowEffect;
  callbacks: EffectFieldCallbacks;
}) {
  return (
    <>
      <div className="flex flex-col gap-1">
        <span className="text-[11px] text-paper-muted">Цвет</span>
        <HexColorRow
          value={innerGlow.color}
          onChange={(color) => callbacks.onCommit({ innerGlow: { ...innerGlow, color } })}
        />
      </div>
      <LiveSliderRow
        label="Непрозрачность"
        value={Math.round(innerGlow.opacity * 100)}
        min={0}
        max={100}
        unit="%"
        onChangeStart={callbacks.onBeginDrag}
        onChange={(v) =>
          callbacks.onLiveChange({ innerGlow: { ...innerGlow, opacity: v / 100 } })
        }
        onChangeEnd={callbacks.onEndDrag}
      />
      <LiveSliderRow
        label="Радиус"
        value={innerGlow.blur}
        min={0}
        max={50}
        unit=" px"
        onChangeStart={callbacks.onBeginDrag}
        onChange={(blur) =>
          callbacks.onLiveChange({ innerGlow: { ...innerGlow, blur } })
        }
        onChangeEnd={callbacks.onEndDrag}
      />
      <Select
        value={innerGlow.source}
        options={[
          { value: 'edge', label: 'От краёв' },
          { value: 'center', label: 'От центра' },
        ]}
        onChange={(v) =>
          callbacks.onCommit({
            innerGlow: { ...innerGlow, source: v as InnerGlowEffect['source'] },
          })
        }
        ariaLabel="Источник свечения"
      />
    </>
  );
}

export function FeatherEffectFields({
  feather,
  callbacks,
}: {
  feather: FeatherEffect;
  callbacks: EffectFieldCallbacks;
}) {
  return (
    <LiveSliderRow
      label="Радиус"
      value={feather.radius}
      min={0}
      max={80}
      unit=" px"
      onChangeStart={callbacks.onBeginDrag}
      onChange={(radius) => callbacks.onLiveChange({ feather: { radius } })}
      onChangeEnd={callbacks.onEndDrag}
    />
  );
}

export function GrainEffectFields({
  grain,
  callbacks,
}: {
  grain: GrainEffect;
  callbacks: EffectFieldCallbacks;
}) {
  return (
    <>
      <LiveSliderRow
        label="Интенсивность"
        value={grain.intensity}
        min={0}
        max={100}
        unit="%"
        onChangeStart={callbacks.onBeginDrag}
        onChange={(intensity) =>
          callbacks.onLiveChange({ grain: { ...grain, intensity } })
        }
        onChangeEnd={callbacks.onEndDrag}
      />
      <LiveSliderRow
        label="Размер зерна"
        value={grain.size}
        min={1}
        max={6}
        unit=" px"
        onChangeStart={callbacks.onBeginDrag}
        onChange={(size) => callbacks.onLiveChange({ grain: { ...grain, size } })}
        onChangeEnd={callbacks.onEndDrag}
      />
      <Checkbox
        checked={grain.monochrome}
        onChange={(monochrome) =>
          callbacks.onCommit({ grain: { ...grain, monochrome } })
        }
        label="Монохромное зерно"
      />
    </>
  );
}

export function PosterizeEffectFields({
  posterize,
  callbacks,
}: {
  posterize: PosterizeEffect;
  callbacks: EffectFieldCallbacks;
}) {
  return (
    <LiveSliderRow
      label="Уровней тона"
      value={posterize.levels}
      min={2}
      max={16}
      onChangeStart={callbacks.onBeginDrag}
      onChange={(levels) => callbacks.onLiveChange({ posterize: { levels } })}
      onChangeEnd={callbacks.onEndDrag}
    />
  );
}

export function DuotoneEffectFields({
  duotone,
  callbacks,
}: {
  duotone: DuotoneEffect;
  callbacks: EffectFieldCallbacks;
}) {
  return (
    <>
      <div className="flex flex-col gap-1">
        <span className="text-[11px] text-paper-muted">Тени</span>
        <HexColorRow
          value={duotone.shadowColor}
          onChange={(shadowColor) =>
            callbacks.onCommit({ duotone: { ...duotone, shadowColor } })
          }
        />
      </div>
      <div className="flex flex-col gap-1">
        <span className="text-[11px] text-paper-muted">Света</span>
        <HexColorRow
          value={duotone.highlightColor}
          onChange={(highlightColor) =>
            callbacks.onCommit({ duotone: { ...duotone, highlightColor } })
          }
        />
      </div>
      <LiveSliderRow
        label="Сила"
        value={Math.round(duotone.intensity * 100)}
        min={0}
        max={100}
        unit="%"
        onChangeStart={callbacks.onBeginDrag}
        onChange={(v) =>
          callbacks.onLiveChange({ duotone: { ...duotone, intensity: v / 100 } })
        }
        onChangeEnd={callbacks.onEndDrag}
      />
    </>
  );
}
