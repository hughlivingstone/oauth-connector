import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type MouseEvent,
  type ReactNode
} from "react";

interface RouteContextValue {
  path: string;
  navigate: (to: string) => void;
}

const RouteContext = createContext<RouteContextValue | null>(null);

export function RouterProvider({ children }: { children: ReactNode }) {
  const [path, setPath] = useState(normalizePath(window.location.pathname));

  useEffect(() => {
    const onPopState = () => {
      setPath(normalizePath(window.location.pathname));
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const navigate = useCallback((to: string) => {
    const next = normalizePath(to);
    if (next !== window.location.pathname) {
      window.history.pushState({}, "", next);
      setPath(next);
    }
  }, []);

  const value = useMemo(() => ({ path, navigate }), [navigate, path]);
  return <RouteContext.Provider value={value}>{children}</RouteContext.Provider>;
}

export function useRouter() {
  const context = useContext(RouteContext);
  if (!context) {
    throw new Error("useRouter must be used inside RouterProvider");
  }
  return context;
}

export function Link({
  to,
  children,
  className,
  title
}: {
  to: string;
  children: ReactNode;
  className?: string;
  title?: string;
}) {
  const { navigate } = useRouter();
  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.altKey ||
      event.ctrlKey ||
      event.shiftKey
    ) {
      return;
    }
    event.preventDefault();
    navigate(to);
  };

  return (
    <a href={to} className={className} title={title} onClick={onClick}>
      {children}
    </a>
  );
}

export function matchTenantRoute(path: string): string | null {
  const match = /^\/tenants\/([^/]+)$/.exec(path);
  return match ? decodeURIComponent(match[1]) : null;
}

function normalizePath(path: string): string {
  if (!path || path === "/") {
    return "/tenants";
  }
  return path.endsWith("/") && path.length > 1 ? path.slice(0, -1) : path;
}
