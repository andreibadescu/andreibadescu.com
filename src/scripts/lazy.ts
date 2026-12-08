/**
 * Loads a player's code only once one of its figures comes near the viewport. Imported statically, the scene
 * and terminal players (about 40 KB of modules) were fetched at high priority next to the fonts and pushed
 * the first paint of the posts that use them past Lighthouse's 100 on mobile.
 */
export const whenNear = (selector: string, load: () => Promise<unknown>) => {
  const figures = document.querySelectorAll(selector);
  if (!figures.length) return;
  if (!('IntersectionObserver' in window)) return void load();
  const io = new IntersectionObserver(
    (entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      void load();
    },
    { rootMargin: '600px 0px' },
  );
  figures.forEach((f) => io.observe(f));
};
