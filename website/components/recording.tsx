'use client';

import 'asciinema-player/dist/bundle/asciinema-player.css';

import { useEffect, useRef } from 'react';

type RecordingProps = {
  /** A file in public/demos, without the extension. */
  name: string;
  /** What happens in the recording, for people who do not see it. */
  label: string;
  /** The moment to show before it plays, in seconds. */
  poster: number;
};

/** Plays a real terminal recording. Its text stays text, so it is sharp at every size and can be selected. */
export function Recording({ name, label, poster }: RecordingProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element) {
      return;
    }
    let dispose: (() => void) | undefined;
    let isGone = false;
    import('asciinema-player').then(async ({ create }) => {
      await document.fonts.ready;
      if (isGone) {
        return;
      }
      const player = create(`/demos/${name}.cast`, element, {
        poster: `npt:${poster}`,
        preload: true,
        theme: 'ggpr',
        terminalFontFamily: 'var(--font-mono)',
        terminalLineHeight: 1.45
      });
      dispose = () => player.dispose();
    });
    return () => {
      isGone = true;
      dispose?.();
    };
  }, [name, poster]);

  return (
    <div className="recording" role="group" aria-label={label}>
      <div ref={ref} />
    </div>
  );
}
