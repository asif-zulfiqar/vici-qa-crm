// The logged-in user (avatar with initials, name and role), the table density choice and
// the logout button.
import { LogOut, Rows3 } from "lucide-react";
import { useAuth, useCurrentUser } from "@/auth/auth-context";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useStoredChoice } from "@/hooks/use-stored-choice";
import { tableDensity } from "@/lib/density";

function initials(name: string): string {
  const parts = name.split(/[\s@._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
}

export function UserMenu() {
  const me = useCurrentUser();
  const { signOut } = useAuth();
  const [density, setDensity] = useStoredChoice(tableDensity);
  const name = me.fullName ?? me.email;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" className="h-9 gap-2 px-1.5 sm:pr-2.5" aria-label={`Account of ${name}`} />}
      >
        <Avatar size="sm">
          <AvatarFallback className="bg-primary/10 text-[11px] font-medium text-primary">{initials(name)}</AvatarFallback>
        </Avatar>
        <span className="hidden max-w-40 truncate text-sm lg:inline">{name}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="grid gap-0.5 py-1.5">
            <span className="truncate text-sm font-medium text-foreground">{name}</span>
            <span className="truncate">{me.email}</span>
            <span>
              Role <span className="text-foreground">{me.role.name}</span>
              {me.team && (
                <>
                  {" "}
                  · Team <span className="text-foreground">{me.team}</span>
                </>
              )}
            </span>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuCheckboxItem
            checked={density === "compact"}
            onCheckedChange={(checked) => setDensity(checked ? "compact" : "comfortable")}
          >
            <Rows3 aria-hidden />
            Compact tables
          </DropdownMenuCheckboxItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => void signOut()}>
          <LogOut aria-hidden />
          Log out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
