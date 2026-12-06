import { useId } from 'react';

interface LocusMarkProps {
  variant?: 'flat' | 'squircle';
  size?: number;
  className?: string;
}

export function LocusMark({
  variant = 'flat',
  size = 18,
  className = '',
}: LocusMarkProps) {
  const uid = useId().replace(/:/g, '');

  if (variant === 'flat') {
    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="80 76 372 350"
        width={size}
        height={size}
        aria-hidden="true"
        className={`shrink-0 ${className}`}
      >
        <path
          d="M 199.36 87.36 C 185.87 92.39, 174.50 102.15, 162.24 109.76 C 138.38 126.96, 106.86 138.41, 95.36 168.00 C 93.86 172.64, 92.86 177.40, 91.52 182.08 C 90.03 251.22, 91.27 321.00, 92.16 390.08 C 93.84 398.20, 98.00 406.86, 106.56 409.92 C 110.09 410.89, 113.94 410.48, 117.44 409.60 C 121.39 407.71, 124.25 404.69, 128.00 402.56 C 163.33 372.80, 202.65 341.09, 216.32 295.36 C 217.29 289.60, 218.59 283.92, 219.20 278.08 C 218.75 218.93, 220.08 159.81, 219.20 100.80 C 218.84 99.72, 217.82 98.79, 217.92 97.60 C 214.97 90.07, 207.08 86.46, 199.36 87.36 Z"
          fill="currentColor"
        />
        <path
          d="M 119.36 413.76 C 128.03 415.42, 137.12 413.63, 145.92 414.40 C 181.14 413.63, 217.07 414.32, 252.16 414.08 C 256.85 414.08, 261.55 414.08, 266.24 414.08 C 303.31 416.21, 339.36 401.49, 362.56 372.16 C 368.30 365.36, 373.17 357.95, 377.28 350.08 C 383.23 340.19, 388.92 330.11, 394.56 320.00 C 403.31 304.65, 411.86 290.11, 420.48 274.56 C 420.36 273.71, 420.78 272.73, 420.16 272.00 C 399.13 270.51, 377.44 271.78, 356.16 271.36 C 334.78 271.61, 313.10 270.55, 292.16 272.64 C 280.34 275.22, 268.48 278.72, 257.60 284.48 C 250.56 288.63, 243.82 293.27, 237.44 298.56 C 233.99 301.82, 230.51 305.03, 227.20 308.48 C 194.65 346.91, 161.92 386.34, 119.36 413.76 Z"
          fill="currentColor"
          fillOpacity="0.86"
        />
        <g fill="currentColor" stroke="currentColor">
          <line
            x1="289.26"
            y1="228.17"
            x2="416.93"
            y2="147.25"
            strokeWidth="12"
            strokeLinecap="round"
          />
          <circle cx="291.05" cy="231.00" r="27.52" stroke="none" />
          <rect
            x="394.56"
            y="125.76"
            width="48.32"
            height="48.64"
            rx="14.40"
            ry="14.40"
            stroke="none"
          />
        </g>
      </svg>
    );
  }

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 512 512"
      width={size}
      height={size}
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <defs>
        <linearGradient id={`${uid}-bg`} x1="50%" y1="0%" x2="50%" y2="100%">
          <stop offset="0%" stopColor="#272729" />
          <stop offset="28%" stopColor="#19191b" />
          <stop offset="65%" stopColor="#0f0f10" />
          <stop offset="100%" stopColor="#09090a" />
        </linearGradient>
        <linearGradient id={`${uid}-rim`} x1="50%" y1="0%" x2="50%" y2="100%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.22" />
          <stop offset="18%" stopColor="#ffffff" stopOpacity="0.06" />
          <stop offset="55%" stopColor="#ffffff" stopOpacity="0" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0.03" />
        </linearGradient>
        <linearGradient id={`${uid}-left`} x1="75%" y1="5%" x2="25%" y2="95%">
          <stop offset="0%" stopColor="#f7f7f8" />
          <stop offset="40%" stopColor="#e3e3e6" />
          <stop offset="75%" stopColor="#c3c2c8" />
          <stop offset="100%" stopColor="#a7a6ad" />
        </linearGradient>
        <linearGradient id={`${uid}-bottom`} x1="85%" y1="10%" x2="15%" y2="95%">
          <stop offset="0%" stopColor="#f3f3f5" />
          <stop offset="50%" stopColor="#dcdce0" />
          <stop offset="100%" stopColor="#c0bfc5" />
        </linearGradient>
        <linearGradient id={`${uid}-node`} x1="85%" y1="10%" x2="15%" y2="90%">
          <stop offset="0%" stopColor="#f5f5f7" />
          <stop offset="100%" stopColor="#dcdce0" />
        </linearGradient>
      </defs>
      <path
        d="M 119.00 1.00 L 393.00 1.00 C 461.44 1.00, 511.00 50.56, 511.00 119.00 L 511.00 393.00 C 511.00 461.44, 461.44 511.00, 393.00 511.00 L 119.00 511.00 C 50.56 511.00, 1.00 461.44, 1.00 393.00 L 1.00 119.00 C 1.00 50.56, 50.56 1.00, 119.00 1.00 Z"
        fill={`url(#${uid}-bg)`}
        stroke={`url(#${uid}-rim)`}
        strokeWidth="2"
      />
      <g>
        <path
          d="M 199.36 87.36 C 185.87 92.39, 174.50 102.15, 162.24 109.76 C 138.38 126.96, 106.86 138.41, 95.36 168.00 C 93.86 172.64, 92.86 177.40, 91.52 182.08 C 90.03 251.22, 91.27 321.00, 92.16 390.08 C 93.84 398.20, 98.00 406.86, 106.56 409.92 C 110.09 410.89, 113.94 410.48, 117.44 409.60 C 121.39 407.71, 124.25 404.69, 128.00 402.56 C 163.33 372.80, 202.65 341.09, 216.32 295.36 C 217.29 289.60, 218.59 283.92, 219.20 278.08 C 218.75 218.93, 220.08 159.81, 219.20 100.80 C 218.84 99.72, 217.82 98.79, 217.92 97.60 C 214.97 90.07, 207.08 86.46, 199.36 87.36 Z"
          fill={`url(#${uid}-left)`}
        />
        <path
          d="M 119.36 413.76 C 128.03 415.42, 137.12 413.63, 145.92 414.40 C 181.14 413.63, 217.07 414.32, 252.16 414.08 C 256.85 414.08, 261.55 414.08, 266.24 414.08 C 303.31 416.21, 339.36 401.49, 362.56 372.16 C 368.30 365.36, 373.17 357.95, 377.28 350.08 C 383.23 340.19, 388.92 330.11, 394.56 320.00 C 403.31 304.65, 411.86 290.11, 420.48 274.56 C 420.36 273.71, 420.78 272.73, 420.16 272.00 C 399.13 270.51, 377.44 271.78, 356.16 271.36 C 334.78 271.61, 313.10 270.55, 292.16 272.64 C 280.34 275.22, 268.48 278.72, 257.60 284.48 C 250.56 288.63, 243.82 293.27, 237.44 298.56 C 233.99 301.82, 230.51 305.03, 227.20 308.48 C 194.65 346.91, 161.92 386.34, 119.36 413.76 Z"
          fill={`url(#${uid}-bottom)`}
        />
        <g fill={`url(#${uid}-node)`} stroke={`url(#${uid}-node)`}>
          <line
            x1="289.26"
            y1="228.17"
            x2="416.93"
            y2="147.25"
            strokeWidth="10.04"
            strokeLinecap="round"
          />
          <circle cx="291.05" cy="231.00" r="27.52" stroke="none" />
          <rect
            x="394.56"
            y="125.76"
            width="48.32"
            height="48.64"
            rx="14.40"
            ry="14.40"
            stroke="none"
          />
        </g>
      </g>
    </svg>
  );
}
