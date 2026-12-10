'use client';

import dynamic from 'next/dynamic';
import { useTheme } from 'next-themes';
import { useEffect, useState } from 'react';
import type { DesignVariant } from '@/store/settingsStore';
import { brand } from '@/utils/theme';
import styles from './DesignBackdrop.module.css';

const MeshGradient = dynamic(
  () => import('@paper-design/shaders-react').then((module) => module.MeshGradient),
  { ssr: false }
);

function PaperBackground() {
  const { resolvedTheme } = useTheme();
  const [supported, setSupported] = useState(false);
  useEffect(() => {
    const context = document.createElement('canvas').getContext('webgl2');
    if (context) {
      setSupported(true);
      context.getExtension('WEBGL_lose_context')?.loseContext();
    }
  }, []);

  return supported ? (
    <MeshGradient
      className={styles.mesh}
      colors={brand.paperBackdrop[resolvedTheme === 'dark' ? 'dark' : 'light']}
      distortion={0.6}
      swirl={0.55}
      grainOverlay={0.1}
      speed={0}
      frame={4200}
      minPixelRatio={1}
      maxPixelCount={1_200_000}
    />
  ) : null;
}

export function DesignBackdrop({ design }: { design: DesignVariant }) {
  return (
    <div aria-hidden="true" className={styles.backdrop} data-backdrop={design}>
      {design === 'design1' && <PaperBackground />}
      {design === 'design2' && <div className={styles.grid} />}
    </div>
  );
}
