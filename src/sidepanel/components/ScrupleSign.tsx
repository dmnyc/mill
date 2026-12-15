/**
 * The scruple sign (℈), drawn from the official Scruple icon
 * (github.com/scruple-money/scruple, assets/scruple-icon.svg, MIT) so it doesn't depend
 * on a fallback font. Fills with the current text color.
 */
export function ScrupleSign({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 80.4 100" aria-hidden="true" focusable="false">
      <path fill="currentColor" d="M33.78 100Q21.25 100 13.9 97.14Q6.53 94.28 3.26 89.78Q0 85.28 0 80.11Q0 74.25 3.74 70.91Q7.49 67.58 13.9 67.58Q14.71 77.79 19.55 84.53Q24.38 91.28 34.19 91.28Q41.96 91.28 47 86.44Q52.04 81.6 54.63 73.23Q57.22 64.85 57.49 53.95H25.47V45.78H57.49Q57.08 27.93 52.58 18.33Q48.09 8.72 37.06 8.72Q30.51 8.72 26.7 11.78Q22.88 14.85 21.25 19.42Q19.62 23.98 19.62 28.61Q11.85 28.61 7.08 26.09Q2.31 23.57 2.31 17.58Q2.31 13.22 5.65 9.19Q8.99 5.18 16.35 2.59Q23.7 0 35.83 0Q51.08 0 60.97 5.92Q70.84 11.85 75.61 22.48Q80.38 33.1 80.38 47.41Q80.38 63.76 74.86 75.54Q69.34 87.33 58.92 93.67Q48.5 100 33.78 100Z" />
    </svg>
  );
}
