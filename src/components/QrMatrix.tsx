"use client";

import React, { useMemo } from "react";
import { buildQrSvgPaths } from "@/lib/qr";

interface QrMatrixProps {
  value: string;
  size?: number;
  fgColor?: string;
  bgColor?: string;
  className?: string;
  ariaLabel?: string;
}

export const QrMatrix: React.FC<QrMatrixProps> = ({
  value,
  size = 64,
  fgColor = "#0f172a",
  bgColor = "#ffffff",
  className = "",
  ariaLabel = "Scannable QR Code",
}) => {
  const { size: matrixSize, pathData } = useMemo(
    () => buildQrSvgPaths(value),
    [value]
  );

  return (
    <svg
      width={size}
      height={size}
      viewBox={`-1 -1 ${matrixSize + 2} ${matrixSize + 2}`}
      shapeRendering="crispEdges"
      className={className}
      role="img"
      aria-label={ariaLabel}
    >
      <rect
        x={-1}
        y={-1}
        width={matrixSize + 2}
        height={matrixSize + 2}
        fill={bgColor}
      />
      <path d={pathData} fill={fgColor} />
    </svg>
  );
};
