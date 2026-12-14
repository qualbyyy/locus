import { Checkbox, Select } from '../../controls';
import type {
  DistortEffect,
  Effect3D,
  LiveOffsetEffect,
  LiveTransformEffect,
  WarpEffect,
  WarpStyle,
} from '../../../core/types';
import { WARP_STYLES, type EffectFieldCallbacks } from './effectTargets';
import { LiveSliderRow } from './LiveSliderRow';

export function WarpEffectFields({
  warp,
  callbacks,
}: {
  warp: WarpEffect;
  callbacks: EffectFieldCallbacks;
}) {
  return (
    <>
      <div className="flex flex-col gap-1">
        <span className="text-[11px] text-paper-muted">Стиль</span>
        <Select
          value={warp.style}
          options={WARP_STYLES}
          ariaLabel="Стиль деформации"
          onChange={(style) =>
            callbacks.onCommit({ warp: { ...warp, style: style as WarpStyle } })
          }
        />
      </div>
      <LiveSliderRow
        label="Изгиб"
        value={warp.bend}
        min={-100}
        max={100}
        unit="%"
        onChangeStart={callbacks.onBeginDrag}
        onChange={(bend) => callbacks.onLiveChange({ warp: { ...warp, bend } })}
        onChangeEnd={callbacks.onEndDrag}
      />
      <LiveSliderRow
        label="Искажение X"
        value={warp.distortH}
        min={-100}
        max={100}
        unit="%"
        onChangeStart={callbacks.onBeginDrag}
        onChange={(distortH) => callbacks.onLiveChange({ warp: { ...warp, distortH } })}
        onChangeEnd={callbacks.onEndDrag}
      />
      <LiveSliderRow
        label="Искажение Y"
        value={warp.distortV}
        min={-100}
        max={100}
        unit="%"
        onChangeStart={callbacks.onBeginDrag}
        onChange={(distortV) => callbacks.onLiveChange({ warp: { ...warp, distortV } })}
        onChangeEnd={callbacks.onEndDrag}
      />
    </>
  );
}

export function DistortEffectFields({
  distort,
  callbacks,
}: {
  distort: DistortEffect;
  callbacks: EffectFieldCallbacks;
}) {
  if (distort.kind === 'zigzag') {
    return (
      <>
        <LiveSliderRow
          label="Размер"
          value={distort.size}
          min={1}
          max={50}
          unit=" px"
          onChangeStart={callbacks.onBeginDrag}
          onChange={(size) => callbacks.onLiveChange({ distort: { ...distort, size } })}
          onChangeEnd={callbacks.onEndDrag}
        />
        <LiveSliderRow
          label="Складок на сегмент"
          value={distort.ridges}
          min={1}
          max={20}
          onChangeStart={callbacks.onBeginDrag}
          onChange={(ridges) => callbacks.onLiveChange({ distort: { ...distort, ridges } })}
          onChangeEnd={callbacks.onEndDrag}
        />
        <Checkbox
          checked={distort.smooth}
          onChange={(smooth) => callbacks.onCommit({ distort: { ...distort, smooth } })}
          label="Сглаженные волны"
        />
      </>
    );
  }
  if (distort.kind === 'roughen') {
    return (
      <>
        <LiveSliderRow
          label="Размер"
          value={distort.size}
          min={1}
          max={40}
          unit=" px"
          onChangeStart={callbacks.onBeginDrag}
          onChange={(size) => callbacks.onLiveChange({ distort: { ...distort, size } })}
          onChangeEnd={callbacks.onEndDrag}
        />
        <LiveSliderRow
          label="Детализация"
          value={distort.detail}
          min={1}
          max={15}
          onChangeStart={callbacks.onBeginDrag}
          onChange={(detail) => callbacks.onLiveChange({ distort: { ...distort, detail } })}
          onChangeEnd={callbacks.onEndDrag}
        />
        <LiveSliderRow
          label="Вариант (seed)"
          value={distort.seed}
          min={1}
          max={50}
          onChangeStart={callbacks.onBeginDrag}
          onChange={(seed) => callbacks.onLiveChange({ distort: { ...distort, seed } })}
          onChangeEnd={callbacks.onEndDrag}
        />
      </>
    );
  }
  if (distort.kind === 'roundCorners') {
    return (
      <LiveSliderRow
        label="Радиус"
        value={distort.radius}
        min={0}
        max={80}
        unit=" px"
        onChangeStart={callbacks.onBeginDrag}
        onChange={(radius) =>
          callbacks.onLiveChange({ distort: { kind: 'roundCorners', radius } })
        }
        onChangeEnd={callbacks.onEndDrag}
      />
    );
  }
  if (distort.kind === 'tweak') {
    return (
      <>
        <LiveSliderRow
          label="Сдвиг X"
          value={distort.amountX}
          min={-60}
          max={60}
          unit=" px"
          onChangeStart={callbacks.onBeginDrag}
          onChange={(amountX) => callbacks.onLiveChange({ distort: { ...distort, amountX } })}
          onChangeEnd={callbacks.onEndDrag}
        />
        <LiveSliderRow
          label="Сдвиг Y"
          value={distort.amountY}
          min={-60}
          max={60}
          unit=" px"
          onChangeStart={callbacks.onBeginDrag}
          onChange={(amountY) => callbacks.onLiveChange({ distort: { ...distort, amountY } })}
          onChangeEnd={callbacks.onEndDrag}
        />
        <LiveSliderRow
          label="Вариант (seed)"
          value={distort.seed}
          min={1}
          max={50}
          onChangeStart={callbacks.onBeginDrag}
          onChange={(seed) => callbacks.onLiveChange({ distort: { ...distort, seed } })}
          onChangeEnd={callbacks.onEndDrag}
        />
      </>
    );
  }
  if (distort.kind === 'scribble') {
    return (
      <>
        <LiveSliderRow
          label="Угол"
          value={distort.angle}
          min={-180}
          max={180}
          unit="°"
          onChangeStart={callbacks.onBeginDrag}
          onChange={(angle) => callbacks.onLiveChange({ distort: { ...distort, angle } })}
          onChangeEnd={callbacks.onEndDrag}
        />
        <LiveSliderRow
          label="Шаг штрихов"
          value={distort.spacing}
          min={3}
          max={40}
          unit=" px"
          onChangeStart={callbacks.onBeginDrag}
          onChange={(spacing) => callbacks.onLiveChange({ distort: { ...distort, spacing } })}
          onChangeEnd={callbacks.onEndDrag}
        />
        <LiveSliderRow
          label="Неровность"
          value={distort.variation}
          min={0}
          max={100}
          unit="%"
          onChangeStart={callbacks.onBeginDrag}
          onChange={(variation) => callbacks.onLiveChange({ distort: { ...distort, variation } })}
          onChangeEnd={callbacks.onEndDrag}
        />
        <LiveSliderRow
          label="Вариант (seed)"
          value={distort.seed}
          min={1}
          max={50}
          onChangeStart={callbacks.onBeginDrag}
          onChange={(seed) => callbacks.onLiveChange({ distort: { ...distort, seed } })}
          onChangeEnd={callbacks.onEndDrag}
        />
      </>
    );
  }
  return (
    <LiveSliderRow
      label="Степень"
      value={distort.amount}
      min={-100}
      max={100}
      unit="%"
      onChangeStart={callbacks.onBeginDrag}
      onChange={(amount) =>
        callbacks.onLiveChange({ distort: { kind: 'puckerBloat', amount } })
      }
      onChangeEnd={callbacks.onEndDrag}
    />
  );
}

export function Effect3DFields({
  effect3d,
  callbacks,
}: {
  effect3d: Effect3D;
  callbacks: EffectFieldCallbacks;
}) {
  return (
    <>
      <LiveSliderRow
        label="Наклон X"
        value={effect3d.rotateX}
        min={-75}
        max={75}
        unit="°"
        onChangeStart={callbacks.onBeginDrag}
        onChange={(rotateX) =>
          callbacks.onLiveChange({ effect3d: { ...effect3d, rotateX } })
        }
        onChangeEnd={callbacks.onEndDrag}
      />
      <LiveSliderRow
        label="Поворот Y"
        value={effect3d.rotateY}
        min={-75}
        max={75}
        unit="°"
        onChangeStart={callbacks.onBeginDrag}
        onChange={(rotateY) =>
          callbacks.onLiveChange({ effect3d: { ...effect3d, rotateY } })
        }
        onChangeEnd={callbacks.onEndDrag}
      />
      <LiveSliderRow
        label="Поворот Z"
        value={effect3d.rotateZ}
        min={-180}
        max={180}
        unit="°"
        onChangeStart={callbacks.onBeginDrag}
        onChange={(rotateZ) =>
          callbacks.onLiveChange({ effect3d: { ...effect3d, rotateZ } })
        }
        onChangeEnd={callbacks.onEndDrag}
      />
      <LiveSliderRow
        label="Перспектива"
        value={effect3d.perspective}
        min={0}
        max={100}
        unit="%"
        onChangeStart={callbacks.onBeginDrag}
        onChange={(perspective) =>
          callbacks.onLiveChange({ effect3d: { ...effect3d, perspective } })
        }
        onChangeEnd={callbacks.onEndDrag}
      />
      {effect3d.kind === 'extrude' && (
        <>
          <LiveSliderRow
            label="Глубина"
            value={effect3d.depth}
            min={0}
            max={120}
            unit=" px"
            onChangeStart={callbacks.onBeginDrag}
            onChange={(depth) =>
              callbacks.onLiveChange({ effect3d: { ...effect3d, depth } })
            }
            onChangeEnd={callbacks.onEndDrag}
          />
          <LiveSliderRow
            label="Интенсивность теней"
            value={Math.round(effect3d.shade * 100)}
            min={0}
            max={100}
            unit="%"
            onChangeStart={callbacks.onBeginDrag}
            onChange={(v) =>
              callbacks.onLiveChange({ effect3d: { ...effect3d, shade: v / 100 } })
            }
            onChangeEnd={callbacks.onEndDrag}
          />
        </>
      )}
    </>
  );
}

export function LiveTransformEffectFields({
  liveTransform,
  callbacks,
}: {
  liveTransform: LiveTransformEffect;
  callbacks: EffectFieldCallbacks;
}) {
  return (
    <>
      <LiveSliderRow
        label="Копии"
        value={liveTransform.copies}
        min={1}
        max={24}
        onChangeStart={callbacks.onBeginDrag}
        onChange={(copies) =>
          callbacks.onLiveChange({ liveTransform: { ...liveTransform, copies } })
        }
        onChangeEnd={callbacks.onEndDrag}
      />
      <LiveSliderRow
        label="Сдвиг X"
        value={liveTransform.moveX}
        min={-200}
        max={200}
        unit=" px"
        onChangeStart={callbacks.onBeginDrag}
        onChange={(moveX) =>
          callbacks.onLiveChange({ liveTransform: { ...liveTransform, moveX } })
        }
        onChangeEnd={callbacks.onEndDrag}
      />
      <LiveSliderRow
        label="Сдвиг Y"
        value={liveTransform.moveY}
        min={-200}
        max={200}
        unit=" px"
        onChangeStart={callbacks.onBeginDrag}
        onChange={(moveY) =>
          callbacks.onLiveChange({ liveTransform: { ...liveTransform, moveY } })
        }
        onChangeEnd={callbacks.onEndDrag}
      />
      <LiveSliderRow
        label="Масштаб"
        value={liveTransform.scaleX}
        min={25}
        max={150}
        unit="%"
        onChangeStart={callbacks.onBeginDrag}
        onChange={(scale) =>
          callbacks.onLiveChange({
            liveTransform: { ...liveTransform, scaleX: scale, scaleY: scale },
          })
        }
        onChangeEnd={callbacks.onEndDrag}
      />
      <LiveSliderRow
        label="Поворот"
        value={liveTransform.rotate}
        min={-180}
        max={180}
        unit="°"
        onChangeStart={callbacks.onBeginDrag}
        onChange={(rotate) =>
          callbacks.onLiveChange({ liveTransform: { ...liveTransform, rotate } })
        }
        onChangeEnd={callbacks.onEndDrag}
      />
    </>
  );
}

export function LiveOffsetEffectFields({
  liveOffset,
  callbacks,
}: {
  liveOffset: LiveOffsetEffect;
  callbacks: EffectFieldCallbacks;
}) {
  return (
    <>
      <LiveSliderRow
        label="Сдвиг"
        value={liveOffset.distance}
        min={-80}
        max={80}
        unit=" px"
        onChangeStart={callbacks.onBeginDrag}
        onChange={(distance) =>
          callbacks.onLiveChange({ liveOffset: { ...liveOffset, distance } })
        }
        onChangeEnd={callbacks.onEndDrag}
      />
      <Select
        value={liveOffset.join}
        options={[
          { value: 'round', label: 'Скруглённые углы' },
          { value: 'miter', label: 'Острые углы' },
          { value: 'bevel', label: 'Скошенные углы' },
        ]}
        onChange={(v) =>
          callbacks.onCommit({
            liveOffset: { ...liveOffset, join: v as LiveOffsetEffect['join'] },
          })
        }
        ariaLabel="Тип стыка"
      />
      <Checkbox
        checked={liveOffset.keepOriginal}
        onChange={(keepOriginal) =>
          callbacks.onCommit({ liveOffset: { ...liveOffset, keepOriginal } })
        }
        label="Сохранить исходник"
      />
    </>
  );
}
