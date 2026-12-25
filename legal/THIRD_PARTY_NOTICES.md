# Сторонние компоненты с открытым исходным кодом (Open-Source Notices)

Программа **Locus** использует сторонние библиотеки и наборы векторной графики с открытым исходным кодом. Исключительные права на перечисленные ниже компоненты принадлежат их соответствующим правообладателям и регулируются условиями указанных лицензий.

## Интерфейс и клиентская часть

- **React** / **React DOM** — MIT License (Meta Platforms, Inc. and affiliates)
- **Paper.js** — MIT License (Juerg Lehni & Jonathan Puckey)
- **Zustand** — MIT License (Poimandres)
- **Zundo** — MIT License (charkour)
- **Lucide React** — ISC License (Lucide Contributors)
- **Tailwind CSS** — MIT License (Tailwind Labs, Inc.)
- **pdf-lib** / **@pdf-lib/fontkit** — MIT License (Andrew Dillon)
- **ag-psd** — MIT License (Agamnentzar)
- **JSZip** — MIT or GPL-3.0-or-later (Stuart Knightley; используется по лицензии MIT)

## Встроенный каталог иконок и фигур

Все перечисленные наборы иконок и фигур разрешено использовать в учебных, личных и коммерческих проектах при сохранении уведомлений об авторстве и лицензии:

- **Lucide Icons** (249 иконок, контурный стиль 24×24, из локального `lucide-react` v1.79.0) — **ISC License** (отдельные иконки, производные от **Feather** Cole Bemis, распространяются по **MIT License**). Полный текст лицензии: `legal/LUCIDE-ISC-MIT.txt`. Источник: https://lucide.dev
- **Heroicons 24/solid** (227 иконок, залитый стиль 24×24, Tailwind Labs, Inc.) — **MIT License**. Источник: https://github.com/tailwindlabs/heroicons/tree/616b7a4dbbf3d011760af8066262cd5c6b3868f3/optimized/24/solid. Полный текст лицензии: `legal/HEROICONS-MIT.txt`.
- **Material 3 Expressive Shapes (`MaterialShapes`)** (35 фигур, The Android Open Source Project) — **Apache License 2.0**. Источник: https://github.com/androidx/androidx/blob/080d2b3e5326ba80392d93442c4a51a02dc22650/compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/MaterialShapes.kt (математика `androidx.graphics.shapes`, коммит `952bcfc49bbc8acb0ec31721483ae928a510179d`). Изменения для Locus: параметрические описания `RoundedPolygon` переведены в замкнутые кубические кривые Безье в нормализованном `viewBox` `0 0 1 1` с точностью 5 знаков после запятой. Полный текст лицензии: `legal/APACHE-2.0.txt`.

## Десктопная оболочка (Rust / Tauri)

- **Tauri** (`tauri`, `tauri-build`, `@tauri-apps/api`, плагины `dialog`, `fs`, `http`, `opener`) — Apache-2.0 or MIT License (Tauri Programme within The Commons Conservancy)
- **Serde** / **serde_json** — Apache-2.0 or MIT License (Erick Tryzelaar & David Tolnay)

---

Полные тексты лицензий сторонних наборов иконок и фигур включены в каталог `legal/` и доступны в разделе «Компоненты Open-Source» внутри приложения.
