import type { DemoPosterSample } from './demoPosterSamples';
import type { PosterGlowInteractionPreview } from './posterGlowDefaults';

type GlowingPosterCardProps = {
  sample: DemoPosterSample;
  interactionPreview: PosterGlowInteractionPreview;
  selected: boolean;
  onSelect: () => void;
  glowEnabled: boolean;
};

/**
 * 双层小海报卡片：后层模糊副本 + 前层正常海报，支持 hover / focus / selected 增强发光。
 */
export function GlowingPosterCard({
  sample,
  interactionPreview,
  selected,
  onSelect,
  glowEnabled,
}: GlowingPosterCardProps) {
  const forceHover = interactionPreview === 'hover';

  return (
    <article className="poster-glow-card">
      <button
        type="button"
        className="poster-glow-card__hit"
        data-force-hover={forceHover ? 'true' : undefined}
        aria-pressed={selected}
        onClick={onSelect}
      >
        <div className="poster-glow-card__stack">
          {glowEnabled ? (
            <img
              className="poster-glow-card__glow"
              src={sample.posterUrl}
              alt=""
              aria-hidden="true"
              decoding="async"
              loading="lazy"
              width={114}
              height={171}
            />
          ) : null}
          <div className="poster-glow-card__front-wrap">
            <img
              className="poster-glow-card__front"
              src={sample.posterUrl}
              alt={`${sample.title} (${sample.year}) poster`}
              decoding="async"
              loading="lazy"
              width={114}
              height={171}
            />
          </div>
        </div>
      </button>
      <div className="poster-glow-card__meta">
        <div className="poster-glow-card__title" title={sample.title}>
          {sample.title}
        </div>
        <div>{sample.year}</div>
      </div>
    </article>
  );
}