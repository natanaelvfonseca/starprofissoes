import { createFileRoute, redirect } from "@tanstack/react-router";

// Keep old bookmarks working without exposing the retired demonstration portal.
export const Route = createFileRoute("/aluno")({
  beforeLoad: () => { throw redirect({ to: "/", replace: true }); },
});
