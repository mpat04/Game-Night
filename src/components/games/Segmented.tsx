import type { SettingOption, SettingValue } from "@/games/types";

/** Row of chunky choice buttons, used for every host setting. With `many`, several can be on (never none). */
export function Segmented({ label, help, options, value, many = false, onChange }: {
  label: string;
  help?: string;
  options: SettingOption[];
  value: SettingValue;
  many?: boolean;
  onChange: (v: SettingValue) => void;
}) {
  const picked = many ? String(value).split(",") : [];
  const isOn = (o: SettingOption) => (many ? picked.includes(String(o.value)) : o.value === value);
  function choose(o: SettingOption) {
    if (!many) return onChange(o.value);
    // Rebuild in option order, so the same picks always give the same value.
    const next = options.filter((x) => (x === o ? !isOn(o) : isOn(x)));
    if (next.length) onChange(next.map((x) => String(x.value)).join(","));
  }
  const all = many && options.every(isOn);
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1.5 font-display text-lg font-semibold">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => {
          const on = isOn(o);
          return (
            <button
              key={String(o.value)}
              type="button"
              aria-pressed={on}
              onClick={() => choose(o)}
              className={`min-h-11 rounded-xl border-[3px] border-ink px-3 py-1.5 font-display font-semibold transition-transform active:translate-y-0.5 ${
                on ? "bg-butter shadow-[0_3px_0_var(--color-ink)]" : "bg-paper text-ink-soft hover:text-ink"
              }`}
            >
              {o.label}
            </button>
          );
        })}
        {many && !all && (
          <button type="button" className="min-h-11 px-2 py-1.5 text-sm font-bold text-ink-soft underline" onClick={() => onChange(options.map((o) => String(o.value)).join(","))}>
            Turn all on
          </button>
        )}
      </div>
      {help && <p className="text-sm text-ink-soft">{help}</p>}
    </fieldset>
  );
}
