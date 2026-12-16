import type { SettingOption, SettingValue } from "@/games/types";

/** Row of chunky choice buttons, used for every host setting. */
export function Segmented({ label, help, options, value, onChange }: {
  label: string;
  help?: string;
  options: SettingOption[];
  value: SettingValue;
  onChange: (v: SettingValue) => void;
}) {
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1.5 font-display text-lg font-semibold">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => {
          const on = o.value === value;
          return (
            <button
              key={String(o.value)}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(o.value)}
              className={`rounded-xl border-[3px] border-ink px-3 py-1.5 font-display font-semibold transition-transform active:translate-y-0.5 ${
                on ? "bg-butter shadow-[0_3px_0_var(--color-ink)]" : "bg-paper text-ink-soft hover:text-ink"
              }`}
            >
              {o.label}
            </button>
          );
        })}
      </div>
      {help && <p className="text-sm text-ink-soft">{help}</p>}
    </fieldset>
  );
}
