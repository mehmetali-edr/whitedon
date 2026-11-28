// Static, hand-drawn sunset landscape used behind the faith picker.
// One SVG, no images, no filters, no animation: cheap to paint.
export default function SunsetScene() {
  return (
    <svg className="sunset" viewBox="0 0 1600 400" preserveAspectRatio="xMidYMid slice" aria-hidden>
      <defs>
        <linearGradient id="ss-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2c1a3a" />
          <stop offset="0.32" stopColor="#6a3550" />
          <stop offset="0.58" stopColor="#c8603e" />
          <stop offset="0.74" stopColor="#f0a052" />
          <stop offset="0.86" stopColor="#f6c27a" />
          <stop offset="1" stopColor="#3a1d18" />
        </linearGradient>
        <radialGradient id="ss-sun" cx="0.62" cy="0.78" r="0.5">
          <stop offset="0" stopColor="#fff2cf" stopOpacity="1" />
          <stop offset="0.08" stopColor="#ffd88f" stopOpacity="0.95" />
          <stop offset="0.3" stopColor="#f6a24e" stopOpacity="0.45" />
          <stop offset="1" stopColor="#f6a24e" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="ss-cloud" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#ffcf96" stopOpacity="0.55" />
          <stop offset="0.6" stopColor="#e98a5a" stopOpacity="0.25" />
          <stop offset="1" stopColor="#e98a5a" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="ss-fade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1a0e12" stopOpacity="0.05" />
          <stop offset="0.55" stopColor="#1a0e12" stopOpacity="0" />
          <stop offset="1" stopColor="#170c0f" stopOpacity="0.55" />
        </linearGradient>
      </defs>

      <g transform="scale(1 0.6667)">
      <rect width="1600" height="600" fill="url(#ss-sky)" />
      <rect width="1600" height="600" fill="url(#ss-sun)" />
      <circle cx="992" cy="468" r="34" fill="#fff4d6" />

      {/* clouds: soft streaks lit from below */}
      {[
        [300, 120, 260, 26], [620, 90, 300, 22], [1060, 130, 340, 30], [1380, 80, 240, 20],
        [480, 220, 360, 24], [900, 250, 420, 20], [1250, 230, 300, 18], [180, 300, 260, 16], [1450, 320, 220, 14],
      ].map(([x, y, rx, ry], i) => (
        <ellipse key={i} cx={x} cy={y} rx={rx} ry={ry} fill="url(#ss-cloud)" />
      ))}

      {/* hazy hills, back to front */}
      <path d="M0 470 C 180 420 320 440 470 455 S 760 420 900 448 S 1200 430 1340 452 S 1520 440 1600 450 V600 H0Z" fill="#a0503a" opacity="0.55" />
      <path d="M0 500 C 220 470 380 490 560 500 S 860 478 1040 498 S 1360 486 1600 500 V600 H0Z" fill="#6e3226" opacity="0.75" />
      <path d="M0 530 C 260 515 480 528 700 534 S 1100 520 1300 532 S 1500 528 1600 530 V600 H0Z" fill="#3a1b16" />

      {/* tree silhouettes framing the edges */}
      <g fill="#1d0f0e">
        <path d="M0 600V150c30-10 52 8 64 30 18-12 46-4 58 18 22 2 36 24 30 46 20 14 22 44 4 58 14 22 2 48-22 52 6 26-16 46-40 40-10 22-40 26-56 10l-8 196Z" />
        <path d="M40 600l10-260 8 0 6 260Z" />
        <path d="M150 600c0-60 10-120 30-150-30 4-52-22-40-46-28-8-30-44-6-58-8-26 22-44 44-30 10-24 44-26 56-4 26-6 44 22 32 44 22 16 12 50-14 52 6 24-22 40-42 28l-6 164Z" opacity="0.92" />
        <path d="M1600 600V120c-34-8-56 12-66 34-20-12-48-2-58 22-24 2-38 26-30 48-22 14-22 46-2 60-14 22 0 50 26 52-4 28 20 46 44 38 12 22 44 24 58 6l6 220Z" />
        <path d="M1460 600c0-70-8-130-28-160 30 2 50-24 38-48 26-10 26-46 2-58 6-26-24-42-46-28-12-24-46-24-56 0-26-4-42 24-30 46-22 18-10 52 16 52-4 26 24 40 44 26l4 170Z" opacity="0.92" />
      </g>

      <rect width="1600" height="600" fill="url(#ss-fade)" />
      </g>
    </svg>
  );
}
