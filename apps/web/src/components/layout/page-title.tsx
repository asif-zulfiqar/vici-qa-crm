// Where you are, in the top bar: "Monitor › Live floor", or "Monitor › Agents › 1004" on an
// agent's page. On a phone only the last part shows.
import { Link, useLocation } from "react-router";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { activeNavItem, NAV_GROUP_LABELS } from "@/lib/nav";

export function PageTitle() {
  const { pathname } = useLocation();
  const item = activeNavItem(pathname);
  if (!item) return null;
  // "/agents/1004" -> "1004": a page below a menu item.
  const sub = pathname.startsWith(`${item.path}/`) ? decodeURIComponent(pathname.slice(item.path.length + 1)) : null;

  return (
    <Breadcrumb className="min-w-0">
      <BreadcrumbList className="flex-nowrap">
        <BreadcrumbItem className="hidden md:inline-flex">{NAV_GROUP_LABELS[item.group]}</BreadcrumbItem>
        <BreadcrumbSeparator className="hidden md:block" />
        {sub ? (
          <>
            <BreadcrumbItem className="hidden sm:inline-flex">
              <BreadcrumbLink render={<Link to={item.path} />}>{item.label}</BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator className="hidden sm:block" />
            <BreadcrumbItem className="min-w-0">
              <BreadcrumbPage className="truncate">{sub}</BreadcrumbPage>
            </BreadcrumbItem>
          </>
        ) : (
          <BreadcrumbItem className="min-w-0">
            <BreadcrumbPage className="truncate">{item.label}</BreadcrumbPage>
          </BreadcrumbItem>
        )}
      </BreadcrumbList>
    </Breadcrumb>
  );
}
