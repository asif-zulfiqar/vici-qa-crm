// An agent's name that opens the agent's page (day timeline and metrics), on every page.
// Without agents.view / agents.view_own it is plain text. A click inside a clickable table row
// opens the agent, not the row.
import { Link } from "react-router";
import type { AgentRef } from "@vici/shared";
import { agentLabel } from "@/hooks/use-agents";
import { useCan } from "@/hooks/use-can";
import { agentPath } from "@/lib/nav";
import { cn } from "@/lib/utils";

export function AgentLink({ agent, day, className }: { agent: AgentRef; day?: string; className?: string }) {
  const canOpen = useCan("agents.view", "agents.view_own");
  const label = agentLabel(agent);
  if (!canOpen || !agent.vicidialUser) return <span className={cn("font-medium", className)}>{label}</span>;
  return (
    <Link
      to={agentPath(agent.vicidialUser, day)}
      onClick={(e) => e.stopPropagation()}
      className={cn("font-medium underline-offset-4 hover:underline", className)}
    >
      {label}
    </Link>
  );
}
