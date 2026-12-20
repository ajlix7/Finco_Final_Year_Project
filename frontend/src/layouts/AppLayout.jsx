import React from "react";
import Brand from "../components/Brand";
import { useState } from "react";
import { Menu, X } from "lucide-react";
import { Link, Outlet, useLocation } from "react-router-dom";
import Sidebar from "../components/Sidebar";
export default function AppLayout() {
  const { pathname } = useLocation();
  const claims = pathname === "/claims";
  const toggle = React.useRef(null);
  React.useEffect(() => {
    setOpen(false);
    window.scrollTo(0, 0);
  }, [pathname]);
  const [open, setOpen] = useState(false);
  return (
    <div
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          setOpen(false);
          toggle.current.focus();
        }
      }}
    >
      <header className={claims ? "claimHeader" : ""}>
        <button
          ref={toggle}
          aria-label="Toggle navigation"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? <X /> : <Menu />}
        </button>
        {claims ? (
          <>
            <strong>New expense claim</strong>
            <details>
              <summary>Profile</summary>
              <div>
                Sample profile
                <br />
                <Link to="/sign-in">Sign in</Link>
              </div>
            </details>
          </>
        ) : (
          <Brand />
        )}
      </header>
      <Sidebar open={open} onClose={() => setOpen(false)} />
      <main key={pathname} className={claims ? "claimMain" : ""}>
        <div className="account">
          <span>Finco &middot; Sample data</span>
          <details>
            <summary>Profile</summary>
            <div>
              General manager
              <br />
              <Link to="/sign-in">Sign in</Link>
            </div>
          </details>
          <span>General manager</span>
          <Link to="/alerts">Alerts (3)</Link>
        </div>
        <Outlet />
      </main>
    </div>
  );
}
