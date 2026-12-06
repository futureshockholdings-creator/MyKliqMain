import React from "react";
import { Link, useLocation, useSearch } from "wouter";
import { Button } from "@/components/ui/button";
import { uiText } from "@/i18n/interfaceText";
import { toast } from "@/hooks/use-toast";

class RouteRecovery extends React.Component<{
  children: React.ReactNode;
}, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error("[RouteRecovery] Unable to display page:", error, info.componentStack);
    // A rendering exception does not prove a post was deleted. Keep the app
    // shell available without mislabeling connection or programming failures.
    toast({ title: uiText("This page couldn’t be displayed. Please try again."), duration: 3000 });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="mx-auto max-w-md p-6 space-y-4 text-center">
        <p>{uiText("This page couldn’t be displayed. Please try again.")}</p>
        <div className="flex flex-wrap justify-center gap-3">
          <Button onClick={() => this.setState({ failed: false })}>{uiText("Try again")}</Button>
          <Button asChild variant="outline"><Link href="/">{uiText("Home")}</Link></Button>
        </div>
      </div>
    );
  }
}

/** Navigation and the toaster remain mounted even if a route fails to render. */
export function RouteErrorBoundary({ children }: { children: React.ReactNode }) {
  const [path] = useLocation();
  const search = useSearch();
  return <RouteRecovery key={`${path}?${search}`}>{children}</RouteRecovery>;
}
