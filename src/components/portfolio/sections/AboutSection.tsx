import { PortfolioRichText } from "@/components/portfolio/PortfolioRichText";

type AboutSectionProps = {
  name: string;
  bio: string | null;
  location: string | null;
};

export function AboutSection({
  name,
  bio,
  location,
}: AboutSectionProps) {
  return (
    <section
      id="about"
      className="relative overflow-hidden border-t border-white/5 px-6 py-24 sm:py-32"
    >
      <div className="pointer-events-none absolute right-0 top-1/2 h-[450px] w-[450px] -translate-y-1/2 rounded-full bg-[#722BFF]/10 blur-[130px]" />

      <div className="relative mx-auto max-w-7xl">
        <p className="text-sm font-medium uppercase tracking-[0.3em] text-[#D9A441]">
          About
        </p>

        <div className="mt-5 grid gap-12 lg:grid-cols-[0.8fr_1.2fr]">
          <div>
            <h2 className="text-4xl font-semibold tracking-tight sm:text-5xl">
              About {name}
            </h2>

            {location && (
              <p className="mt-5 text-sm text-white/35">
                Based in {location}
              </p>
            )}
          </div>

          <div>
            {bio?.trim() && <PortfolioRichText text={bio} className="max-w-3xl text-base leading-7 text-white/70 sm:text-lg sm:leading-8" />}
          </div>
        </div>
      </div>
    </section>
  );
}
