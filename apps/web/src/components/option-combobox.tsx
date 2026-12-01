// A searchable dropdown with an "All ..." meaning when empty (agent, team): type a part of the
// name to narrow the list; the x button goes back to "All". "" means "All" for the caller.
// Built on shadcn's Combobox (Base UI), which handles keyboard and screen readers.
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox";
import { cn } from "@/lib/utils";
import type { Option } from "./option-select";

export function OptionCombobox({
  value,
  onChange,
  options,
  allLabel,
  ariaLabel,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  options: readonly Option[];
  allLabel: string;
  ariaLabel: string;
  className?: string;
}) {
  // A value from the URL that is not in the list (e.g. an old agent) still shows.
  const chosen = value === "" ? null : (options.find((o) => o.value === value) ?? { value, label: value });
  const items = chosen && !options.some((o) => o.value === chosen.value) ? [...options, chosen] : [...options];

  return (
    <Combobox
      items={items}
      value={chosen}
      onValueChange={(next: Option | null) => onChange(next?.value ?? "")}
      itemToStringLabel={(item: Option) => item.label}
      isItemEqualToValue={(a: Option, b: Option) => a.value === b.value}
    >
      <ComboboxInput placeholder={allLabel} aria-label={ariaLabel} showClear={chosen !== null} className={cn("w-44", className)} />
      <ComboboxContent>
        <ComboboxEmpty>Nothing matches.</ComboboxEmpty>
        <ComboboxList>
          {(item: Option) => (
            <ComboboxItem key={item.value} value={item}>
              {item.label}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
