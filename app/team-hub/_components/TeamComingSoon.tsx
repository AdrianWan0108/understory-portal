export function TeamComingSoon({
  eyebrow = "Team Hub",
  title,
  description,
}: {
  eyebrow?: string;
  title: string;
  description: string;
}) {
  return (
    <main className="px-5 py-10 sm:px-8 sm:py-14 lg:px-12">
      <div className="mx-auto max-w-5xl">
        <header>
          <p className="text-xs font-bold text-[#7D4698]">
            {eyebrow}
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-[-0.04em] text-[#1C1330] sm:text-4xl">
            {title}
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-[#6F6A78] sm:text-base">
            {description}
          </p>
        </header>

        <section className="mt-8 rounded-2xl border border-[#E4DEF0] bg-white p-8 sm:p-12">
          <span className="inline-flex rounded-full bg-[#EEE3FA] px-3 py-1.5 text-xs font-bold text-[#7D4698]">
            Coming soon
          </span>
          <h2 className="mt-5 text-xl font-semibold text-[#1E1030]">
            This workspace is being prepared.
          </h2>
          <p className="mt-3 max-w-xl text-sm leading-6 text-[#6F6A78]">
            The section is in place and ready for its full workflow in the next
            build phase.
          </p>
          <span className="mt-7 block h-1.5 w-14 rounded-full bg-[#E9B44C]" />
        </section>
      </div>
    </main>
  );
}
