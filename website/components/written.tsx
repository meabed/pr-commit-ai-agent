'use client';

import { type KeyboardEvent, useId, useState } from 'react';

import { runs } from '../lib/runs';

const classOf = (line: string) => {
  if (line.startsWith('+')) {
    return 'diff-added';
  }
  if (line.startsWith('-')) {
    return 'diff-removed';
  }
  return line.startsWith('#') ? 'diff-file' : undefined;
};

/** Real changes next to the text that the tool wrote for them. */
export function Written() {
  const id = useId();
  const [active, setActive] = useState(0);
  const { before, diff, after, text } = runs[active];

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) {
      return;
    }
    const next = (active + step + runs.length) % runs.length;
    setActive(next);
    (event.currentTarget.children[next] as HTMLElement).focus();
  };

  return (
    <div className="written">
      <div className="written-tabs" role="tablist" aria-label="Examples" onKeyDown={onKeyDown}>
        {runs.map(({ name }, index) => (
          <button
            key={name}
            type="button"
            role="tab"
            id={`${id}-${index}`}
            aria-selected={index === active}
            aria-controls={`${id}-panel`}
            tabIndex={index === active ? 0 : -1}
            onClick={() => setActive(index)}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="written-panes" role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${active}`}>
        <section className="written-pane">
          <h3>{before}</h3>
          <pre className="written-diff">
            {diff.split('\n').map((line, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: the lines never move
              <span key={index} className={classOf(line)}>
                {line}
              </span>
            ))}
          </pre>
        </section>
        <section className="written-pane">
          <h3>{after}</h3>
          <pre className="written-text">
            {text.split('\n').map((line, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: the lines never move
              <span key={index}>{line}</span>
            ))}
          </pre>
        </section>
      </div>
    </div>
  );
}
