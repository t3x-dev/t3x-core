import { T3XArt } from '@/components/art/T3XArt';
import { artThemes } from '@/domain/artTheme';

/** Every campaign of the T3X art, to compare before one becomes the current one. */
export function ArtGallery() {
  return (
    <section className="border-b border-[var(--stroke-divider)] py-6">
      <h2 className="text-lg font-semibold">T3X art</h2>
      <ul className="mt-3 grid gap-4 sm:grid-cols-2">
        {Object.entries(artThemes).map(([name, theme]) => (
          <li key={name}>
            <div className="relative h-64 overflow-hidden rounded-[var(--corner-art)]">
              <T3XArt theme={theme} />
            </div>
            <p className="mt-2 text-sm capitalize">{name}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
