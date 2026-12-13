import { useEffect, useRef, useState } from 'react';

type PosterGlowBackLayerProps = {
  src: string;
  loading: 'eager' | 'lazy';
  imgKey: string;
};

/**
 * 仅当卡片进入视口（含预加载边距）时挂载后层 `<img>`，降低屏外发光成本。
 */
export function PosterGlowBackLayer({ src, loading, imgKey }: PosterGlowBackLayerProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    if (typeof IntersectionObserver === 'undefined') {
      setIsVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.target !== host) continue;
          if (entry.isIntersecting) setIsVisible(true);
          else setIsVisible(false);
        }
      },
      { root: null, rootMargin: '120px 0px', threshold: 0.01 },
    );
    observer.observe(host);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={hostRef} className="pointer-events-none absolute inset-0 z-0" aria-hidden>
      {isVisible ? (
        <img
          key={imgKey}
          draggable={false}
          className="filmbase-poster-glow-back"
          src={src}
          alt=""
          aria-hidden="true"
          decoding="async"
          loading={loading}
          referrerPolicy="no-referrer"
        />
      ) : null}
    </div>
  );
}