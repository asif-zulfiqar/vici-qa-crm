// A segmented control: pick one of a few options (period, view, "Role default / Granted /
// Removed"). Built on shadcn's ToggleGroup, so arrow keys move between the options and the
// pressed one is announced to screen readers. Clicking the chosen option again keeps it.
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";

export type SegmentedOption<T extends string> = {
  value: T;
  label: string;
  /** Classes for this option while it is chosen (e.g. green for "Granted"). */
  activeClassName?: string;
  title?: string;
};

const SIZE = {
  sm: "h-6 px-2 text-xs",
  default: "h-7 px-3 text-sm",
} as const;

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  disabled,
  size = "sm",
  className,
}: {
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (value: T) => void;
  ariaLabel: string;
  disabled?: boolean;
  size?: keyof typeof SIZE;
  className?: string;
}) {
  return (
    <ToggleGroup
      aria-label={ariaLabel}
      value={[value]}
      onValueChange={(next: unknown[]) => {
        const picked = next.find((v): v is T => typeof v === "string" && v !== value);
        if (picked !== undefined) onChange(picked);
      }}
      disabled={disabled}
      spacing={0.5}
      className={cn("max-w-full flex-wrap rounded-lg bg-muted p-0.5", className)}
    >
      {options.map((o) => (
        <ToggleGroupItem
          key={o.value}
          value={o.value}
          title={o.title}
          className={cn(
            "min-w-0 rounded-md font-medium text-muted-foreground hover:bg-transparent hover:text-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-xs",
            SIZE[size],
            value === o.value && o.activeClassName,
          )}
        >
          {o.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
